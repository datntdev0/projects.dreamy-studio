use crate::features::postproduction::videoeditor::models::EncoderSpectrum;
use crate::features::postproduction::videoeditor::models::EncoderSpectrumDisplay;
use crate::features::postproduction::videoeditor::models::EncoderSpectrumSide;
use std::f32::consts::TAU;

const PERCENT: f32 = 100.0;
const MIN_THICKNESS: f32 = 1.0;
const EDGE: f32 = 0.5;
const MARGIN: f32 = 2.0;
const VISIBLE_HEIGHT: f32 = 0.5;
const DEGENERATE: f32 = 1e-6;
const CHANNEL_MAX: f32 = 255.0;
const HUE_TURN: f32 = 360.0;
const WHITE: Rgb = [1.0, 1.0, 1.0];
const HEX_LENGTH: usize = 7;

type Rgb = [f32; 3];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Region {
    pub left: u32,
    pub top: u32,
    pub width: u32,
    pub height: u32,
}

impl Region {
    pub fn full(width: u32, height: u32) -> Self {
        Self {
            left: 0,
            top: 0,
            width,
            height,
        }
    }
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

struct Band {
    base: Point,
    normal: Point,
    height: f32,
    inside: Rgb,
    outside: Rgb,
}

struct Mark {
    point: Point,
    glow: f32,
    inside: Rgb,
    outside: Rgb,
}

struct Stroke {
    from: Mark,
    to: Mark,
}

#[derive(Clone, Copy)]
struct Pen {
    radius: f32,
    inner: f32,
    outer: f32,
    additive: bool,
}

struct Scene {
    bands: Vec<Band>,
    reach: f32,
    pen: Pen,
}

pub struct Raster {
    region: Region,
    pixels: Vec<f32>,
}

pub fn draw(
    levels: &[f32],
    spectrum: &EncoderSpectrum,
    width: u32,
    height: u32,
    scale: f32,
) -> Vec<u8> {
    let mut raster = Raster::new(Region::full(width, height));
    raster.paint(levels, spectrum, (width, height), scale);
    let mut bytes = Vec::new();
    raster.write_rgba(&mut bytes);
    bytes
}

pub fn is_hex_color(text: &str) -> bool {
    parse_color(text).is_some()
}

pub fn bounds(spectrum: &EncoderSpectrum, width: u32, height: u32, scale: f32) -> Region {
    if !spectrum.composite {
        return Region::full(width, height);
    }
    let full = vec![1.0; spectrum.bands.max(1) as usize];
    let scene = Scene::new(&full, spectrum, (width, height), scale);
    let mut points = Vec::new();
    for band in &scene.bands {
        points.push(band.base);
        points.extend(
            side_signs(spectrum.side)
                .iter()
                .map(|sign| band.base.offset(band.normal, sign * band.height)),
        );
    }
    let margin = scene.pen.radius + MARGIN;
    let (low, high) = extent(points.iter().copied(), margin);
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

impl Raster {
    pub fn new(region: Region) -> Self {
        Self {
            region,
            pixels: vec![0.0; region.width as usize * region.height as usize * 4],
        }
    }

    pub fn paint(
        &mut self,
        levels: &[f32],
        spectrum: &EncoderSpectrum,
        frame: (u32, u32),
        scale: f32,
    ) {
        self.clear(spectrum.composite);
        let scene = Scene::new(levels, spectrum, frame, scale);
        for stroke in scene.strokes(spectrum) {
            self.stroke(&stroke, scene.pen, scene.reach);
        }
    }

    pub fn write_rgba(&self, bytes: &mut Vec<u8>) {
        bytes.clear();
        bytes.reserve(self.pixels.len());
        for pixel in self.pixels.as_chunks::<4>().0 {
            bytes.extend(straight(pixel));
        }
    }

    fn clear(&mut self, composite: bool) {
        let alpha = if composite { 0.0 } else { 1.0 };
        for pixel in self.pixels.as_chunks_mut::<4>().0 {
            *pixel = [0.0, 0.0, 0.0, alpha];
        }
    }

    fn stroke(&mut self, stroke: &Stroke, pen: Pen, reach: f32) {
        let (from, to) = (stroke.from.point, stroke.to.point);
        let (low, high) = extent([from, to].into_iter(), pen.radius + 1.0);
        let region = self.region;
        let left = low.x.floor().max(region.left as f32) as u32;
        let top = low.y.floor().max(region.top as f32) as u32;
        let right = (high.x.ceil().max(0.0) as u32).min(region.left + region.width);
        let bottom = (high.y.ceil().max(0.0) as u32).min(region.top + region.height);
        let axis = to.minus(from);
        let span = axis.dot(axis);
        for y in top..bottom {
            for x in left..right {
                let pixel = Point::new(x as f32 + EDGE, y as f32 + EDGE);
                let along = if span < DEGENERATE {
                    0.0
                } else {
                    (pixel.minus(from).dot(axis) / span).clamp(0.0, 1.0)
                };
                let distance = pixel.minus(from.offset(axis, along)).length();
                let coverage = 1.0 - smoothstep(pen.inner, pen.outer, distance);
                if coverage > 0.0 {
                    let color = stroke_color(stroke, along, reach);
                    self.blend(x - region.left, y - region.top, color, coverage, pen);
                }
            }
        }
    }

    fn blend(&mut self, x: u32, y: u32, color: Rgb, coverage: f32, pen: Pen) {
        let index = (y as usize * self.region.width as usize + x as usize) * 4;
        let pixel = &mut self.pixels[index..index + 4];
        let source = [
            color[0] * coverage,
            color[1] * coverage,
            color[2] * coverage,
            coverage,
        ];
        let keep = if pen.additive { 1.0 } else { 1.0 - coverage };
        for (channel, value) in pixel.iter_mut().zip(source) {
            *channel = (value + *channel * keep).min(1.0);
        }
    }
}

fn straight(pixel: &[f32; 4]) -> [u8; 4] {
    let alpha = pixel[3];
    if alpha <= 0.0 {
        return [0, 0, 0, 0];
    }
    let channel = |value: f32| ((value / alpha).clamp(0.0, 1.0) * CHANNEL_MAX).round() as u8;
    [
        channel(pixel[0]),
        channel(pixel[1]),
        channel(pixel[2]),
        (alpha.clamp(0.0, 1.0) * CHANNEL_MAX).round() as u8,
    ]
}

fn smoothstep(edge_from: f32, edge_to: f32, value: f32) -> f32 {
    let t = ((value - edge_from) / (edge_to - edge_from)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

fn mix(from: f32, to: f32, amount: f32) -> f32 {
    from + (to - from) * amount
}

fn mix_rgb(from: Rgb, to: Rgb, amount: f32) -> Rgb {
    [
        mix(from[0], to[0], amount),
        mix(from[1], to[1], amount),
        mix(from[2], to[2], amount),
    ]
}

fn stroke_color(stroke: &Stroke, along: f32, reach: f32) -> Rgb {
    let glow = (mix(stroke.from.glow, stroke.to.glow, along).abs() / reach).min(1.0);
    let inside = mix_rgb(stroke.from.inside, stroke.to.inside, along);
    let outside = mix_rgb(stroke.from.outside, stroke.to.outside, along);
    mix_rgb(inside, outside, glow)
}

fn side_signs(side: EncoderSpectrumSide) -> &'static [f32] {
    match side {
        EncoderSpectrumSide::A => &[1.0],
        EncoderSpectrumSide::B => &[-1.0],
        EncoderSpectrumSide::Both => &[1.0, -1.0],
    }
}

impl Scene {
    fn new(levels: &[f32], spectrum: &EncoderSpectrum, frame: (u32, u32), scale: f32) -> Self {
        let count = spectrum.bands.max(1) as usize;
        let reach = (spectrum.max_height as f32 * scale).max(DEGENERATE);
        let radius = (spectrum.thickness as f32 * scale).max(MIN_THICKNESS) / 2.0;
        let softness = (spectrum.softness as f32 / PERCENT).clamp(0.0, 1.0);
        let pen = Pen {
            radius,
            inner: radius * (1.0 - softness) - EDGE,
            outer: radius + EDGE,
            additive: spectrum.blend,
        };
        let palette = palette(levels, spectrum, count);
        let bands = placements(spectrum, frame, count)
            .into_iter()
            .zip(palette)
            .enumerate()
            .map(|(index, ((base, normal), (inside, outside)))| Band {
                base,
                normal,
                height: levels.get(index).copied().unwrap_or(0.0).clamp(0.0, 1.0) * reach,
                inside,
                outside,
            })
            .collect();
        Self { bands, reach, pen }
    }

    fn strokes(&self, spectrum: &EncoderSpectrum) -> Vec<Stroke> {
        match spectrum.display {
            EncoderSpectrumDisplay::Digital => self.bars(spectrum.side),
            EncoderSpectrumDisplay::Dots => self.dots(spectrum.side),
            EncoderSpectrumDisplay::Lines => self.lines(spectrum.side, spectrum.polar),
        }
    }

    fn bars(&self, side: EncoderSpectrumSide) -> Vec<Stroke> {
        let (low, high) = match side {
            EncoderSpectrumSide::A => (0.0, 1.0),
            EncoderSpectrumSide::B => (0.0, -1.0),
            EncoderSpectrumSide::Both => (-1.0, 1.0),
        };
        self.bands
            .iter()
            .map(|band| Stroke {
                from: tip(band, low),
                to: tip(band, high),
            })
            .collect()
    }

    fn dots(&self, side: EncoderSpectrumSide) -> Vec<Stroke> {
        let mut strokes = Vec::new();
        for band in &self.bands {
            let signs = if band.height < VISIBLE_HEIGHT {
                &side_signs(side)[..1]
            } else {
                side_signs(side)
            };
            strokes.extend(signs.iter().map(|sign| Stroke {
                from: tip(band, *sign),
                to: tip(band, *sign),
            }));
        }
        strokes
    }

    fn lines(&self, side: EncoderSpectrumSide, polar: bool) -> Vec<Stroke> {
        let count = self.bands.len();
        let closed = polar && count > 2;
        let links = if closed { count } else { count - 1 };
        let mut strokes = Vec::new();
        for sign in side_signs(side) {
            if count == 1 {
                strokes.push(Stroke {
                    from: tip(&self.bands[0], *sign),
                    to: tip(&self.bands[0], *sign),
                });
            }
            strokes.extend((0..links).map(|index| Stroke {
                from: tip(&self.bands[index], *sign),
                to: tip(&self.bands[(index + 1) % count], *sign),
            }));
        }
        strokes
    }
}

fn tip(band: &Band, sign: f32) -> Mark {
    Mark {
        point: band.base.offset(band.normal, sign * band.height),
        glow: sign * band.height,
        inside: band.inside,
        outside: band.outside,
    }
}

fn frame_point(x: f64, y: f64, frame: (u32, u32)) -> Point {
    Point::new(
        x as f32 / PERCENT * frame.0 as f32,
        y as f32 / PERCENT * frame.1 as f32,
    )
}

fn placements(spectrum: &EncoderSpectrum, frame: (u32, u32), count: usize) -> Vec<(Point, Point)> {
    let start = frame_point(spectrum.start_x, spectrum.start_y, frame);
    let end = frame_point(spectrum.end_x, spectrum.end_y, frame);
    if spectrum.polar {
        polar_placements(start, end, count)
    } else {
        linear_placements(start, end, count)
    }
}

fn linear_placements(start: Point, end: Point, count: usize) -> Vec<(Point, Point)> {
    let path = end.minus(start);
    let length = path.length();
    let direction = if length < DEGENERATE {
        Point::new(1.0, 0.0)
    } else {
        Point::new(path.x / length, path.y / length)
    };
    let normal = Point::new(direction.y, -direction.x);
    (0..count)
        .map(|index| {
            let along = (index as f32 + 0.5) / count as f32;
            (start.offset(path, along), normal)
        })
        .collect()
}

fn polar_placements(center: Point, edge: Point, count: usize) -> Vec<(Point, Point)> {
    let path = edge.minus(center);
    let radius = path.length();
    let origin = path.y.atan2(path.x);
    (0..count)
        .map(|index| {
            let angle = origin + TAU * index as f32 / count as f32;
            let normal = Point::new(angle.cos(), angle.sin());
            (center.offset(normal, radius), normal)
        })
        .collect()
}

fn palette(levels: &[f32], spectrum: &EncoderSpectrum, count: usize) -> Vec<(Rgb, Rgb)> {
    let inside = parse_color(&spectrum.inside_color).unwrap_or(WHITE);
    let outside = parse_color(&spectrum.outside_color).unwrap_or(WHITE);
    let shift = spectrum.hue_shift as f32;
    if shift == 0.0 {
        return vec![(inside, outside); count];
    }
    let phase = if spectrum.dynamic_hue {
        shift * loudest(levels) as f32 / count as f32
    } else {
        0.0
    };
    (0..count)
        .map(|index| {
            let turn = shift * hue_position(index, count, spectrum.symmetry) + phase;
            (rotate_hue(inside, turn), rotate_hue(outside, turn))
        })
        .collect()
}

fn hue_position(index: usize, count: usize, symmetry: bool) -> f32 {
    let position = index as f32 / count as f32;
    if symmetry {
        1.0 - (2.0 * position - 1.0).abs()
    } else {
        position
    }
}

fn loudest(levels: &[f32]) -> usize {
    levels
        .iter()
        .enumerate()
        .fold((0, f32::MIN), |best, (index, level)| {
            if *level > best.1 {
                (index, *level)
            } else {
                best
            }
        })
        .0
}

fn parse_color(text: &str) -> Option<Rgb> {
    let hex = text.strip_prefix('#')?;
    if text.len() != HEX_LENGTH || !hex.chars().all(|digit| digit.is_ascii_hexdigit()) {
        return None;
    }
    let channel = |at: usize| {
        u8::from_str_radix(&hex[at..at + 2], 16)
            .ok()
            .map(|value| f32::from(value) / CHANNEL_MAX)
    };
    Some([channel(0)?, channel(2)?, channel(4)?])
}

fn rotate_hue(color: Rgb, degrees: f32) -> Rgb {
    let (hue, saturation, lightness) = rgb_to_hsl(color);
    let turned = (hue + degrees / HUE_TURN).rem_euclid(1.0);
    hsl_to_rgb(turned, saturation, lightness)
}

fn rgb_to_hsl(color: Rgb) -> (f32, f32, f32) {
    let [red, green, blue] = color;
    let high = red.max(green).max(blue);
    let low = red.min(green).min(blue);
    let lightness = (high + low) / 2.0;
    let delta = high - low;
    if delta < DEGENERATE {
        return (0.0, 0.0, lightness);
    }
    let saturation = delta / (1.0 - (2.0 * lightness - 1.0).abs()).max(DEGENERATE);
    let sector = if high == red {
        ((green - blue) / delta).rem_euclid(6.0)
    } else if high == green {
        (blue - red) / delta + 2.0
    } else {
        (red - green) / delta + 4.0
    };
    (sector / 6.0, saturation.min(1.0), lightness)
}

fn hsl_to_rgb(hue: f32, saturation: f32, lightness: f32) -> Rgb {
    let chroma = (1.0 - (2.0 * lightness - 1.0).abs()) * saturation;
    let sector = hue * 6.0;
    let second = chroma * (1.0 - (sector.rem_euclid(2.0) - 1.0).abs());
    let (red, green, blue) = match sector as u32 {
        0 => (chroma, second, 0.0),
        1 => (second, chroma, 0.0),
        2 => (0.0, chroma, second),
        3 => (0.0, second, chroma),
        4 => (second, 0.0, chroma),
        _ => (chroma, 0.0, second),
    };
    let base = lightness - chroma / 2.0;
    [red + base, green + base, blue + base]
}
