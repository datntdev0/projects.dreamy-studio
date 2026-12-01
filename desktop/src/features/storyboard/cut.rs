use crate::features::project::models::ProjectError;
use crate::features::project::models::ProjectResult;
use crate::features::storyboard::models::StoryboardFrame;
use crate::features::storyboard::rules::GRID_SIZE;
use image::ImageError;
use image::ImageFormat;
use image::ImageReader;
use image::Rgba;
use image::RgbaImage;
use image::imageops::crop_imm;
use std::ops::Range;
use std::path::Path;

const INK_LUMA: f64 = 245.0;
const BLANK_RATIO: f64 = 0.02;
const SEARCH_RATIO: f64 = 0.25;
const FRAME_EXTENSION: &str = "png";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Cell {
    pub x: u32,
    pub y: u32,
    pub width: u32,
    pub height: u32,
}

impl Cell {
    fn of(columns: &Range<usize>, rows: &Range<usize>) -> Self {
        Self {
            x: columns.start as u32,
            y: rows.start as u32,
            width: columns.end.saturating_sub(columns.start).max(1) as u32,
            height: rows.end.saturating_sub(rows.start).max(1) as u32,
        }
    }
}

pub fn cut_frames(
    sheet: &Path,
    out_dir: &Path,
    panels: u32,
) -> ProjectResult<Vec<StoryboardFrame>> {
    let image = decode(sheet)?;
    let mut frames = Vec::with_capacity(panels as usize);
    for (index, cell) in (0..panels).zip(grid_cells(&image)) {
        frames.push(write_frame(&image, out_dir, index, cell)?);
    }
    Ok(frames)
}

pub fn grid_cells(image: &RgbaImage) -> Vec<Cell> {
    let (columns, rows) = ink_counts(image);
    let column_spans = split_axis(&blank_lines(&columns, image.height()));
    let row_spans = split_axis(&blank_lines(&rows, image.width()));
    let mut cells = Vec::with_capacity(column_spans.len() * row_spans.len());
    for row in &row_spans {
        for column in &column_spans {
            cells.push(Cell::of(column, row));
        }
    }
    cells
}

pub fn split_axis(blank: &[bool]) -> Vec<Range<usize>> {
    let span = content_span(blank);
    let parts = GRID_SIZE as usize;
    let size = span.len() as f64 / parts as f64;
    let reach = (size * SEARCH_RATIO).round() as usize;
    let mut cursor = span.start;
    let mut cells = Vec::with_capacity(parts);
    for boundary in 1..parts {
        let ideal = (span.start as f64 + size * boundary as f64).round() as usize;
        let low = cursor.max(ideal.saturating_sub(reach));
        let (end, next) = match widest_blank_run(blank, low, ideal + reach) {
            Some(gap) => (gap.start, gap.end),
            None => (ideal, ideal),
        };
        cells.push(cursor..end);
        cursor = next;
    }
    cells.push(cursor..span.end);
    cells
}

pub fn content_span(blank: &[bool]) -> Range<usize> {
    let len = blank.len();
    match blank.iter().position(|line| !line) {
        Some(margin) if margin * 2 < len => margin..len - margin,
        _ => 0..len,
    }
}

pub fn widest_blank_run(blank: &[bool], low: usize, high: usize) -> Option<Range<usize>> {
    let mut best: Option<Range<usize>> = None;
    let mut start = None;
    for index in low..=high {
        let is_blank = index < high && blank.get(index).copied().unwrap_or(false);
        match (is_blank, start) {
            (true, None) => start = Some(index),
            (false, Some(from)) => {
                if best.as_ref().is_none_or(|run| index - from > run.len()) {
                    best = Some(from..index);
                }
                start = None;
            }
            _ => {}
        }
    }
    best
}

pub fn blank_lines(ink: &[u32], length: u32) -> Vec<bool> {
    ink.iter()
        .map(|count| length == 0 || f64::from(*count) / f64::from(length) < BLANK_RATIO)
        .collect()
}

pub fn ink_counts(image: &RgbaImage) -> (Vec<u32>, Vec<u32>) {
    let mut columns = vec![0; image.width() as usize];
    let mut rows = vec![0; image.height() as usize];
    for (x, y, pixel) in image.enumerate_pixels() {
        if is_ink(pixel) {
            columns[x as usize] += 1;
            rows[y as usize] += 1;
        }
    }
    (columns, rows)
}

fn is_ink(pixel: &Rgba<u8>) -> bool {
    let [red, green, blue, _] = pixel.0;
    0.299 * f64::from(red) + 0.587 * f64::from(green) + 0.114 * f64::from(blue) < INK_LUMA
}

fn decode(path: &Path) -> ProjectResult<RgbaImage> {
    let reader = ImageReader::open(path)?.with_guessed_format()?;
    Ok(reader.decode().map_err(image_failure)?.to_rgba8())
}

fn write_frame(
    image: &RgbaImage,
    out_dir: &Path,
    index: u32,
    cell: Cell,
) -> ProjectResult<StoryboardFrame> {
    let path = out_dir.join(format!("{index}.{FRAME_EXTENSION}"));
    crop_imm(image, cell.x, cell.y, cell.width, cell.height)
        .to_image()
        .save_with_format(&path, ImageFormat::Png)
        .map_err(image_failure)?;
    Ok(StoryboardFrame {
        index,
        row: index / GRID_SIZE,
        col: index % GRID_SIZE,
        path: path.to_string_lossy().into_owned(),
    })
}

fn image_failure(error: ImageError) -> ProjectError {
    ProjectError::invalid(format!("cannot cut the storyboard sheet: {error}"))
}
