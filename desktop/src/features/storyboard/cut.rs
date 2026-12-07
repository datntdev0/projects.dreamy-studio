use crate::features::storyboard::models::StoryboardFrame;
use crate::features::storyboard::rules::GRID_SIZE;
use crate::models::error::AppError;
use crate::models::error::AppResult;
use image::GenericImageView;
use image::ImageError;
use image::ImageFormat;
use image::ImageReader;
use image::Rgba;
use image::RgbaImage;
use image::imageops::crop_imm;
use std::ops::Range;
use std::path::Path;

const REFERENCE_WIDTH: f64 = 1920.0;
const REFERENCE_HEIGHT: f64 = 1080.0;
const REFERENCE_BORDER: f64 = 12.0;
const BORDER_LUMA: f64 = 96.0;
const BORDER_COVERAGE: f64 = 0.9;
const SEARCH_RATIO: f64 = 0.15;
const PANEL_TRIM: usize = 2;
const INK_LUMA: f64 = 200.0;
const DRAWN_COVERAGE: f64 = 0.02;
const FRAME_EXTENSION: &str = "png";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Cell {
    x: u32,
    y: u32,
    width: u32,
    height: u32,
}

impl Cell {
    fn of(columns: &Range<usize>, rows: &Range<usize>) -> Self {
        Self {
            x: columns.start as u32,
            y: rows.start as u32,
            width: columns.len().max(1) as u32,
            height: rows.len().max(1) as u32,
        }
    }
}

struct BorderSearch<'a> {
    coverage: &'a [f64],
    thickness: f64,
    center: f64,
}

pub fn cut_frames(sheet: &Path, out_dir: &Path) -> AppResult<Vec<StoryboardFrame>> {
    let image = decode(sheet)?;
    let mut frames = Vec::new();
    for (index, cell) in (0..).zip(grid_cells(&image)) {
        if is_drawn(&image, cell) {
            frames.push(write_frame(&image, out_dir, index, cell)?);
        }
    }
    Ok(frames)
}

fn is_drawn(image: &RgbaImage, cell: Cell) -> bool {
    let view = image.view(cell.x, cell.y, cell.width, cell.height);
    let ink = view.pixels().filter(|(_, _, pixel)| is_ink(pixel)).count();
    ink as f64 / f64::from(cell.width * cell.height) >= DRAWN_COVERAGE
}

fn grid_cells(image: &RgbaImage) -> Vec<Cell> {
    let (columns, rows) = border_coverage(image);
    let column_spans = axis_panels(&columns, REFERENCE_WIDTH);
    let row_spans = axis_panels(&rows, REFERENCE_HEIGHT);
    let mut cells = Vec::with_capacity(column_spans.len() * row_spans.len());
    for row in &row_spans {
        for column in &column_spans {
            cells.push(Cell::of(column, row));
        }
    }
    cells
}

fn axis_panels(coverage: &[f64], reference_length: f64) -> Vec<Range<usize>> {
    let thickness = coverage.len() as f64 * REFERENCE_BORDER / reference_length;
    let borders: Vec<Range<usize>> = (0..=GRID_SIZE)
        .map(|border| locate_border(coverage, border, thickness))
        .collect();
    borders
        .windows(2)
        .map(|pair| panel_span(pair[0].end, pair[1].start, coverage.len()))
        .collect()
}

fn locate_border(coverage: &[f64], border: u32, thickness: f64) -> Range<usize> {
    let length = coverage.len() as f64;
    let cell = (length - thickness) / f64::from(GRID_SIZE);
    let search = BorderSearch {
        coverage,
        thickness,
        center: f64::from(border) * cell + thickness / 2.0,
    };
    let reach = cell * SEARCH_RATIO;
    let low = clamp_line(search.center - reach, coverage.len());
    let high = clamp_line((search.center + reach).ceil(), coverage.len());
    best_run(&search, low..high).unwrap_or_else(|| expected_border(&search))
}

fn best_run(search: &BorderSearch, window: Range<usize>) -> Option<Range<usize>> {
    let mut best: Option<Range<usize>> = None;
    for run in border_runs(search.coverage, window) {
        if best
            .as_ref()
            .is_none_or(|current| is_better_run(search.center, &run, current))
        {
            best = Some(run);
        }
    }
    best
}

fn is_better_run(center: f64, candidate: &Range<usize>, current: &Range<usize>) -> bool {
    candidate.len() > current.len()
        || (candidate.len() == current.len()
            && run_distance(center, candidate) < run_distance(center, current))
}

fn run_distance(center: f64, run: &Range<usize>) -> f64 {
    ((run.start + run.end) as f64 / 2.0 - center).abs()
}

fn border_runs(coverage: &[f64], window: Range<usize>) -> Vec<Range<usize>> {
    let mut runs = Vec::new();
    let mut start = None;
    for line in window.clone() {
        match (coverage[line] >= BORDER_COVERAGE, start) {
            (true, None) => start = Some(line),
            (false, Some(from)) => {
                runs.push(from..line);
                start = None;
            }
            _ => {}
        }
    }
    if let Some(from) = start {
        runs.push(from..window.end);
    }
    runs
}

fn expected_border(search: &BorderSearch) -> Range<usize> {
    let length = search.coverage.len();
    let half = search.thickness / 2.0;
    let start = clamp_line(search.center - half, length);
    let end = clamp_line((search.center + half).ceil(), length);
    start..end.max(start)
}

fn clamp_line(position: f64, length: usize) -> usize {
    (position.max(0.0) as usize).min(length)
}

fn panel_span(start: usize, end: usize, length: usize) -> Range<usize> {
    let trimmed = start + PANEL_TRIM..end.saturating_sub(PANEL_TRIM);
    if !trimmed.is_empty() {
        return trimmed;
    }
    if start < end {
        return start..end;
    }
    let first = start.min(length.saturating_sub(1));
    first..first + 1
}

fn border_coverage(image: &RgbaImage) -> (Vec<f64>, Vec<f64>) {
    let mut columns = vec![0u32; image.width() as usize];
    let mut rows = vec![0u32; image.height() as usize];
    for (x, y, pixel) in image.enumerate_pixels() {
        if is_border(pixel) {
            columns[x as usize] += 1;
            rows[y as usize] += 1;
        }
    }
    (
        coverage_ratios(&columns, image.height()),
        coverage_ratios(&rows, image.width()),
    )
}

fn coverage_ratios(counts: &[u32], length: u32) -> Vec<f64> {
    let length = f64::from(length.max(1));
    counts
        .iter()
        .map(|count| f64::from(*count) / length)
        .collect()
}

fn is_border(pixel: &Rgba<u8>) -> bool {
    luma(pixel) < BORDER_LUMA
}

fn is_ink(pixel: &Rgba<u8>) -> bool {
    luma(pixel) < INK_LUMA
}

fn luma(pixel: &Rgba<u8>) -> f64 {
    let [red, green, blue, _] = pixel.0;
    0.299 * f64::from(red) + 0.587 * f64::from(green) + 0.114 * f64::from(blue)
}

fn decode(path: &Path) -> AppResult<RgbaImage> {
    let reader = ImageReader::open(path)?.with_guessed_format()?;
    Ok(reader.decode().map_err(image_failure)?.to_rgba8())
}

fn write_frame(
    image: &RgbaImage,
    out_dir: &Path,
    index: u32,
    cell: Cell,
) -> AppResult<StoryboardFrame> {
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

fn image_failure(error: ImageError) -> AppError {
    AppError::invalid(format!("cannot cut the storyboard sheet: {error}"))
}
