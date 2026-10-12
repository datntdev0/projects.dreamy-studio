use crate::features::postproduction::exporter::spectrum::SPECTRUM_BANDS;
use crate::features::postproduction::exporter::spectrum::SpectrumFrame;
use std::f32::consts::FRAC_PI_2;
use std::f32::consts::TAU;
use tiny_skia::FillRule;
use tiny_skia::LineCap;
use tiny_skia::LineJoin;
use tiny_skia::Mask;
use tiny_skia::Path;
use tiny_skia::PathBuilder;
use tiny_skia::Stroke;
use tiny_skia::Transform;

type Point = (f32, f32);

const STRIP_WIDTH: f32 = 1920.0;
const STRIP_HEIGHT: f32 = 360.0;
const DISC_SIZE: f32 = 1080.0;
const PITCH: f32 = STRIP_WIDTH / SPECTRUM_BANDS as f32;
const MARGIN: f32 = 12.0;
const BASE: f32 = STRIP_HEIGHT - MARGIN;
const SPAN: f32 = STRIP_HEIGHT - 2.0 * MARGIN;
const BAR_WIDTH: f32 = 18.0;
const DOT_ROWS: usize = 12;
const DOT_RADIUS: f32 = 10.0;
const WAVE_STROKE: f32 = 6.0;
const SPOKES: usize = SPECTRUM_BANDS * 2;
const SPOKE_WIDTH: f32 = 9.0;
const SPOKE_INNER: f32 = 300.0;
const SPOKE_OUTER: f32 = 304.0;
const SPOKE_REACH: f32 = 200.0;
const BLOB_BANDS: usize = SPECTRUM_BANDS / 2;
const BLOB_RADIUS: f32 = 320.0;
const BLOB_REACH: f32 = 180.0;
const BLOB_STROKE: f32 = 8.0;
const FILL_ALPHA: u16 = 89;
const ALPHA_MAX: u16 = 255;
const MIN_LINE: f32 = 0.01;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SpectrumShape {
    Bars,
    Mirror,
    Dots,
    Wave,
    Ring,
    Blob,
}

impl SpectrumShape {
    pub const ALL: [Self; 6] = [
        Self::Bars,
        Self::Mirror,
        Self::Dots,
        Self::Wave,
        Self::Ring,
        Self::Blob,
    ];

    pub fn from_id(id: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|shape| shape.id() == id)
    }

    pub fn id(self) -> &'static str {
        match self {
            Self::Bars => "bars",
            Self::Mirror => "mirror",
            Self::Dots => "dots",
            Self::Wave => "wave",
            Self::Ring => "ring",
            Self::Blob => "blob",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::Bars => "Bars",
            Self::Mirror => "Mirror",
            Self::Dots => "Dots",
            Self::Wave => "Wave",
            Self::Ring => "Ring",
            Self::Blob => "Blob",
        }
    }

    pub fn size(self) -> (f32, f32) {
        match self {
            Self::Bars | Self::Mirror | Self::Dots | Self::Wave => (STRIP_WIDTH, STRIP_HEIGHT),
            Self::Ring | Self::Blob => (DISC_SIZE, DISC_SIZE),
        }
    }
}

pub struct SpectrumPainter {
    shape: SpectrumShape,
    transform: Transform,
    mask: Mask,
}

impl SpectrumPainter {
    pub fn new(shape: SpectrumShape, width: u32, height: u32) -> Option<Self> {
        let (natural_width, natural_height) = shape.size();
        Some(Self {
            shape,
            transform: Transform::from_scale(
                width as f32 / natural_width,
                height as f32 / natural_height,
            ),
            mask: Mask::new(width, height)?,
        })
    }

    pub fn paint(&mut self, frame: &SpectrumFrame) -> &[u8] {
        self.mask.clear();
        match self.shape {
            SpectrumShape::Bars => self.stroke(bar_lines(frame), BAR_WIDTH),
            SpectrumShape::Mirror => self.stroke(mirror_lines(frame), BAR_WIDTH),
            SpectrumShape::Dots => self.fill(dot_circles(frame)),
            SpectrumShape::Wave => {
                let points = wave_points(frame);
                self.fill_soft(open_curve(&points));
                self.stroke(open_curve(&points), WAVE_STROKE);
            }
            SpectrumShape::Ring => self.stroke(ring_spokes(frame), SPOKE_WIDTH),
            SpectrumShape::Blob => {
                let points = blob_points(frame);
                self.fill_soft(closed_curve(&points));
                self.stroke(closed_curve(&points), BLOB_STROKE);
            }
        }
        self.mask.data()
    }

    fn fill(&mut self, path: Option<Path>) {
        if let Some(path) = path {
            self.mask
                .fill_path(&path, FillRule::Winding, true, self.transform);
        }
    }

    fn fill_soft(&mut self, path: Option<Path>) {
        self.fill(path);
        for value in self.mask.data_mut() {
            *value = (u16::from(*value) * FILL_ALPHA / ALPHA_MAX) as u8;
        }
    }

    fn stroke(&mut self, path: Option<Path>, width: f32) {
        let stroke = Stroke {
            width,
            line_cap: LineCap::Round,
            line_join: LineJoin::Round,
            ..Stroke::default()
        };
        let scale = self.transform.sx.max(self.transform.sy);
        self.fill(path.and_then(|path| path.stroke(&stroke, scale)));
    }
}

fn band_x(band: usize) -> f32 {
    (band as f32 + 0.5) * PITCH
}

fn push_line(path: &mut PathBuilder, from: Point, to: Point) {
    path.move_to(from.0, from.1);
    path.line_to(to.0, to.1);
}

fn bar_lines(frame: &SpectrumFrame) -> Option<Path> {
    let mut path = PathBuilder::new();
    for (band, level) in frame.iter().enumerate() {
        let (x, length) = (band_x(band), (level * SPAN).max(MIN_LINE));
        push_line(&mut path, (x, BASE), (x, BASE - length));
    }
    path.finish()
}

fn mirror_lines(frame: &SpectrumFrame) -> Option<Path> {
    let middle = STRIP_HEIGHT / 2.0;
    let mut path = PathBuilder::new();
    for (band, level) in frame.iter().enumerate() {
        let (x, half) = (band_x(band), (level * (middle - MARGIN)).max(MIN_LINE));
        push_line(&mut path, (x, middle - half), (x, middle + half));
    }
    path.finish()
}

fn dot_circles(frame: &SpectrumFrame) -> Option<Path> {
    let mut path = PathBuilder::new();
    for (band, level) in frame.iter().enumerate() {
        let lit = ((level * DOT_ROWS as f32).round() as usize).clamp(1, DOT_ROWS);
        for row in 0..lit {
            let y = STRIP_HEIGHT - (row as f32 + 0.5) * PITCH;
            path.push_circle(band_x(band), y, DOT_RADIUS);
        }
    }
    path.finish()
}

fn weighted(before: f32, own: f32, after: f32) -> f32 {
    (before + 2.0 * own + after) / 4.0
}

fn wave_points(frame: &SpectrumFrame) -> Vec<Point> {
    let last = SPECTRUM_BANDS - 1;
    let mut points = Vec::with_capacity(SPECTRUM_BANDS + 2);
    points.push((0.0, BASE));
    for (band, own) in frame.iter().enumerate() {
        let before = frame[band.saturating_sub(1)];
        let after = frame[(band + 1).min(last)];
        let level = weighted(before, *own, after);
        points.push((band_x(band), BASE - level * SPAN));
    }
    points.push((STRIP_WIDTH, BASE));
    points
}

fn midpoint(from: Point, to: Point) -> Point {
    (f32::midpoint(from.0, to.0), f32::midpoint(from.1, to.1))
}

fn open_curve(points: &[Point]) -> Option<Path> {
    let (first, last) = (points.first()?, points.last()?);
    let mut path = PathBuilder::new();
    path.move_to(first.0, first.1);
    for pair in points.windows(2).skip(1) {
        let end = midpoint(pair[0], pair[1]);
        path.quad_to(pair[0].0, pair[0].1, end.0, end.1);
    }
    path.line_to(last.0, last.1);
    path.finish()
}

fn closed_curve(points: &[Point]) -> Option<Path> {
    let start = midpoint(*points.last()?, *points.first()?);
    let mut path = PathBuilder::new();
    path.move_to(start.0, start.1);
    for (index, point) in points.iter().enumerate() {
        let end = midpoint(*point, points[(index + 1) % points.len()]);
        path.quad_to(point.0, point.1, end.0, end.1);
    }
    path.close();
    path.finish()
}

fn mirrored(index: usize, bands: usize) -> usize {
    index.min(bands * 2 - 1 - index)
}

fn polar(index: usize, count: usize, radius: f32) -> Point {
    let angle = FRAC_PI_2 + (index as f32 + 0.5) * TAU / count as f32;
    let centre = DISC_SIZE / 2.0;
    (centre + angle.cos() * radius, centre + angle.sin() * radius)
}

fn ring_spokes(frame: &SpectrumFrame) -> Option<Path> {
    let mut path = PathBuilder::new();
    for spoke in 0..SPOKES {
        let reach = frame[mirrored(spoke, SPECTRUM_BANDS)] * SPOKE_REACH;
        let from = polar(spoke, SPOKES, SPOKE_INNER);
        push_line(&mut path, from, polar(spoke, SPOKES, SPOKE_OUTER + reach));
    }
    path.finish()
}

fn pooled_level(frame: &SpectrumFrame, index: usize) -> f32 {
    let band = mirrored(index, BLOB_BANDS) * 2;
    f32::midpoint(frame[band], frame[band + 1])
}

fn blob_points(frame: &SpectrumFrame) -> Vec<Point> {
    let count = BLOB_BANDS * 2;
    (0..count)
        .map(|index| {
            let before = pooled_level(frame, (index + count - 1) % count);
            let after = pooled_level(frame, (index + 1) % count);
            let level = weighted(before, pooled_level(frame, index), after);
            polar(index, count, BLOB_RADIUS + level * BLOB_REACH)
        })
        .collect()
}
