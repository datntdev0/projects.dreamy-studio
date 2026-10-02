use crate::features::postproduction::videoeditor::models::EncoderSpectrum;

const PERCENT: f32 = 100.0;
const EDGE: f32 = 0.5;
const MARGIN: f32 = 2.0;
const DEGENERATE: f32 = 1e-6;
const MIN_BAR_WIDTH: f32 = 1.0;
const BAR_FILL: f32 = 0.7;
const MIN_LEVEL: f32 = 0.04;
const CHANNEL_MAX: f32 = 255.0;
const HEX_LENGTH: usize = 7;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Region {
    pub left: u32,
    pub top: u32,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, Copy)]
struct Point {
    x: f32,
    y: f32,
}

impl Point {
    fn new(x: f32, y: f32) -> Self {
        Self { x, y }
    }

    fn offset(self, direction: Point, distance: f32) -> Self {
        Self::new(
            self.x + direction.x * distance,
            self.y + direction.y * distance,
        )
    }

    fn minus(self, other: Point) -> Self {
        Self::new(self.x - other.x, self.y - other.y)
    }

    fn dot(self, other: Point) -> f32 {
        self.x * other.x + self.y * other.y
    }

    fn length(self) -> f32 {
        self.x.hypot(self.y)
    }
}

struct Layout {
    origin: Point,
    direction: Point,
    normal: Point,
    slot: f32,
    half_width: f32,
    reach: f32,
}

struct Bar {
    center: Point,
    length: f32,
}

pub struct Raster {
    region: Region,
    color: [u8; 3],
    alpha: Vec<f32>,
}

pub fn is_hex_color(text: &str) -> bool {
    parse_color(text).is_some()
}

pub fn bounds(spectrum: &EncoderSpectrum, width: u32, height: u32, scale: f32) -> Region {
    let Some(layout) = Layout::new(spectrum, (width, height), scale) else {
        return even_region(Point::new(0.0, 0.0), Point::new(0.0, 0.0), width, height);
    };
    let mut points = Vec::new();
    for index in 0..spectrum.bars.max(1) as usize {
        let bar = layout.bar(index, 1.0);
        points.extend(layout.corners(&bar));
    }
    let (low, high) = extent(points.into_iter(), MARGIN);
    even_region(low, high, width, height)
}

fn extent(points: impl Iterator<Item = Point>, margin: f32) -> (Point, Point) {
    let mut low = Point::new(f32::MAX, f32::MAX);
    let mut high = Point::new(f32::MIN, f32::MIN);
    for point in points {
        low = Point::new(low.x.min(point.x), low.y.min(point.y));
        high = Point::new(high.x.max(point.x), high.y.max(point.y));
    }
    (
        Point::new(low.x - margin, low.y - margin),
        Point::new(high.x + margin, high.y + margin),
    )
}

fn even_span(low: f32, high: f32, limit: u32) -> (u32, u32) {
    let limit = limit & !1;
    let start = ((low.max(0.0) as u32) & !1).min(limit.saturating_sub(2));
    let end = (high.max(0.0).ceil() as u32).min(limit);
    let size = (end.saturating_sub(start) + 1) & !1;
    (start, size.max(2).min(limit - start))
}

fn even_region(low: Point, high: Point, width: u32, height: u32) -> Region {
    let (left, region_width) = even_span(low.x, high.x, width);
    let (top, region_height) = even_span(low.y, high.y, height);
    Region {
        left,
        top,
        width: region_width,
        height: region_height,
    }
}

impl Layout {
    fn new(spectrum: &EncoderSpectrum, frame: (u32, u32), scale: f32) -> Option<Self> {
        let start = frame_point(spectrum.start_x, spectrum.start_y, frame);
        let end = frame_point(spectrum.end_x, spectrum.end_y, frame);
        let path = end.minus(start);
        let length = path.length();
        if length < DEGENERATE {
            return None;
        }
        let direction = Point::new(path.x / length, path.y / length);
        let slot = length / spectrum.bars.max(1) as f32;
        Some(Self {
            origin: start,
            direction,
            normal: Point::new(direction.y, -direction.x),
            slot,
            half_width: (slot * BAR_FILL).max(MIN_BAR_WIDTH) / 2.0,
            reach: spectrum.bar_height as f32 * scale,
        })
    }

    fn bar(&self, index: usize, level: f32) -> Bar {
        Bar {
            center: self
                .origin
                .offset(self.direction, self.slot * (index as f32 + 0.5)),
            length: level.max(MIN_LEVEL) * self.reach,
        }
    }

    fn corners(&self, bar: &Bar) -> [Point; 4] {
        let tip = bar.center.offset(self.normal, bar.length);
        [
            bar.center.offset(self.direction, -self.half_width),
            bar.center.offset(self.direction, self.half_width),
            tip.offset(self.direction, -self.half_width),
            tip.offset(self.direction, self.half_width),
        ]
    }

    fn coverage(&self, bar: &Bar, pixel: Point) -> f32 {
        let local = pixel.minus(bar.center);
        let across = local.dot(self.direction);
        let along = local.dot(self.normal);
        overlap(across, -self.half_width, self.half_width) * overlap(along, 0.0, bar.length)
    }
}

fn overlap(position: f32, low: f32, high: f32) -> f32 {
    ((position + EDGE).min(high) - (position - EDGE).max(low)).clamp(0.0, 1.0)
}

fn frame_point(x: f64, y: f64, frame: (u32, u32)) -> Point {
    Point::new(
        x as f32 / PERCENT * frame.0 as f32,
        y as f32 / PERCENT * frame.1 as f32,
    )
}

impl Raster {
    pub fn new(region: Region) -> Self {
        Self {
            region,
            color: [CHANNEL_MAX as u8; 3],
            alpha: vec![0.0; region.width as usize * region.height as usize],
        }
    }

    pub fn paint(
        &mut self,
        levels: &[f32],
        spectrum: &EncoderSpectrum,
        frame: (u32, u32),
        scale: f32,
    ) {
        self.alpha.fill(0.0);
        self.color = parse_color(&spectrum.bar_color).unwrap_or([CHANNEL_MAX as u8; 3]);
        let Some(layout) = Layout::new(spectrum, frame, scale) else {
            return;
        };
        let opacity = (spectrum.bar_opacity as f32 / PERCENT).clamp(0.0, 1.0);
        for index in 0..spectrum.bars.max(1) as usize {
            let level = levels.get(index).copied().unwrap_or(0.0).clamp(0.0, 1.0);
            self.fill_bar(&layout, &layout.bar(index, level), opacity);
        }
    }

    pub fn write_rgba(&self, bytes: &mut Vec<u8>) {
        bytes.clear();
        bytes.reserve(self.alpha.len() * 4);
        let [red, green, blue] = self.color;
        for alpha in &self.alpha {
            if *alpha <= 0.0 {
                bytes.extend([0, 0, 0, 0]);
            } else {
                let value = (alpha.clamp(0.0, 1.0) * CHANNEL_MAX).round() as u8;
                bytes.extend([red, green, blue, value]);
            }
        }
    }

    fn fill_bar(&mut self, layout: &Layout, bar: &Bar, opacity: f32) {
        let (low, high) = extent(layout.corners(bar).into_iter(), 1.0);
        let region = self.region;
        let left = low.x.floor().max(region.left as f32) as u32;
        let top = low.y.floor().max(region.top as f32) as u32;
        let right = (high.x.ceil().max(0.0) as u32).min(region.left + region.width);
        let bottom = (high.y.ceil().max(0.0) as u32).min(region.top + region.height);
        for y in top..bottom {
            for x in left..right {
                let pixel = Point::new(x as f32 + EDGE, y as f32 + EDGE);
                let coverage = layout.coverage(bar, pixel) * opacity;
                if coverage > 0.0 {
                    self.blend(x - region.left, y - region.top, coverage);
                }
            }
        }
    }

    fn blend(&mut self, x: u32, y: u32, coverage: f32) {
        let index = y as usize * self.region.width as usize + x as usize;
        let alpha = &mut self.alpha[index];
        *alpha = coverage + *alpha * (1.0 - coverage);
    }
}

fn parse_color(text: &str) -> Option<[u8; 3]> {
    let hex = text.strip_prefix('#')?;
    if text.len() != HEX_LENGTH || !hex.chars().all(|digit| digit.is_ascii_hexdigit()) {
        return None;
    }
    let channel = |at: usize| u8::from_str_radix(&hex[at..at + 2], 16).ok();
    Some([channel(0)?, channel(2)?, channel(4)?])
}
