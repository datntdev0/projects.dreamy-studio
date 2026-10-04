use crate::features::workflow::models::CellState;
use crate::features::workflow::models::CheckLayer;
use crate::features::workflow::models::LogLevel;
use crate::features::workflow::models::Narration;
use crate::features::workflow::models::ReviewDecision;
use crate::features::workflow::models::RunOrder;
use crate::features::workflow::models::RunStatus;
use crate::features::workflow::models::WaitReason;
use crate::features::workflow::models::WorkflowCell;
use crate::features::workflow::models::WorkflowChapter;
use crate::features::workflow::models::WorkflowCheck;
use crate::features::workflow::models::WorkflowDeliverable;
use crate::features::workflow::models::WorkflowIssue;
use crate::features::workflow::models::WorkflowLogEntry;
use crate::features::workflow::models::WorkflowMode;
use crate::features::workflow::models::WorkflowReview;
use crate::features::workflow::models::WorkflowRun;
use crate::features::workflow::models::WorkflowStep;
use crate::features::workflow::models::WorkflowTemplate;
use rusqlite::Connection;
use rusqlite::OptionalExtension;
use rusqlite::Params;
use rusqlite::Row;
use rusqlite::params;
use rusqlite::types::Type;
use serde::Serialize;
use serde::de::DeserializeOwned;

pub const ACTIVITY_LIMIT: usize = 300;

const RUN_COLUMNS: &str = "id, project_id, template, mode, run_order, status, beat_seconds, \
     max_attempts, steps, gates, created_at, updated_at, narration, \
     heading, pause";

const CELL_COLUMNS: &str =
    "chapter_id, step, state, progress, note, attempts, wait_reason, pipeline_id, feedback, output";

const REVIEW_COLUMNS: &str = "id, chapter_id, step, summary, checks, created_at";

const FINISHED_RUNS: &str = "status NOT IN ('running', 'review', 'paused')";

const RUN_TABLES: [&str; 6] = [
    "ws_workflow_chapters",
    "ws_workflow_cells",
    "ws_workflow_checks",
    "ws_workflow_deliverables",
    "ws_workflow_reviews",
    "ws_workflow_log",
];

pub struct NewRun<'a> {
    pub project_id: i64,
    pub template: WorkflowTemplate,
    pub mode: WorkflowMode,
    pub order: RunOrder,
    pub max_attempts: u32,
    pub beat_seconds: u32,
    pub narration: Narration,
    pub heading: bool,
    pub pause: bool,
    pub steps: &'a [WorkflowStep],
    pub gates: &'a [WorkflowStep],
    pub chapters: &'a [WorkflowChapter],
    pub now: &'a str,
}

#[derive(Debug, Clone, PartialEq)]
pub struct CellRecord {
    pub chapter_id: String,
    pub step: WorkflowStep,
    pub state: CellState,
    pub progress: u8,
    pub note: String,
    pub attempts: u32,
    pub wait_reason: Option<WaitReason>,
    pub pipeline_id: Option<i64>,
    pub feedback: Vec<WorkflowIssue>,
    pub output: Option<serde_json::Value>,
}

pub struct WorkflowRepository<'a> {
    conn: &'a Connection,
}

impl<'a> WorkflowRepository<'a> {
    pub fn new(conn: &'a Connection) -> Self {
        Self { conn }
    }

    pub fn insert_run(&self, run: &NewRun) -> rusqlite::Result<i64> {
        let transaction = self.conn.unchecked_transaction()?;
        transaction.execute(
            "INSERT INTO ws_workflow_runs \
             (project_id, template, mode, run_order, status, beat_seconds, max_attempts, steps, \
              gates, created_at, updated_at, narration, heading, pause) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10, ?11, ?12, ?13)",
            params![
                run.project_id,
                run.template.as_str(),
                run.mode.as_str(),
                run.order.as_str(),
                RunStatus::Running.as_str(),
                run.beat_seconds,
                run.max_attempts,
                to_json(run.steps)?,
                to_json(run.gates)?,
                run.now,
                run.narration.as_str(),
                run.heading,
                run.pause
            ],
        )?;
        let run_id = transaction.last_insert_rowid();
        for chapter in run.chapters {
            insert_chapter(&transaction, run_id, chapter)?;
            for step in run.steps {
                insert_queued_cell(&transaction, run_id, &chapter.id, *step)?;
            }
        }
        transaction.commit()?;
        Ok(run_id)
    }

    pub fn run_ids(&self) -> rusqlite::Result<Vec<i64>> {
        self.query_all(
            "SELECT id FROM ws_workflow_runs ORDER BY updated_at DESC, id DESC",
            [],
            |row| row.get(0),
        )
    }

    pub fn finished_outputs(&self) -> rusqlite::Result<Vec<serde_json::Value>> {
        self.query_all(
            &format!(
                "SELECT output FROM ws_workflow_cells WHERE output IS NOT NULL AND run_id IN                  (SELECT id FROM ws_workflow_runs WHERE {FINISHED_RUNS})"
            ),
            [],
            |row| row_json(row, 0),
        )
    }

    pub fn clear_history(&self) -> rusqlite::Result<usize> {
        let transaction = self.conn.unchecked_transaction()?;
        for table in RUN_TABLES {
            transaction.execute(
                &format!(
                    "DELETE FROM {table} WHERE run_id IN \
                     (SELECT id FROM ws_workflow_runs WHERE {FINISHED_RUNS})"
                ),
                [],
            )?;
        }
        let removed = transaction.execute(
            &format!("DELETE FROM ws_workflow_runs WHERE {FINISHED_RUNS}"),
            [],
        )?;
        transaction.commit()?;
        Ok(removed)
    }

    pub fn load(&self, run_id: i64) -> rusqlite::Result<Option<WorkflowRun>> {
        let Some(mut run) = self.find_run(run_id)? else {
            return Ok(None);
        };
        run.chapters = self.query_all(
            "SELECT chapter_id, seq, title, priority FROM ws_workflow_chapters \
             WHERE run_id = ?1 ORDER BY seq",
            [run_id],
            row_to_chapter,
        )?;
        let mut records = self.cells(run_id)?;
        sort_cells(&mut records, &run.chapters, &run.steps);
        run.cells = records
            .into_iter()
            .map(|record| self.assemble_cell(run_id, record))
            .collect::<rusqlite::Result<_>>()?;
        run.deliverables = self.query_all(
            "SELECT id, chapter_id, step, summary, saved_at FROM ws_workflow_deliverables \
             WHERE run_id = ?1 ORDER BY id",
            [run_id],
            row_to_deliverable,
        )?;
        run.reviews = self.query_all(
            &format!(
                "SELECT {REVIEW_COLUMNS} FROM ws_workflow_reviews \
                 WHERE run_id = ?1 AND decision IS NULL ORDER BY id"
            ),
            [run_id],
            row_to_review,
        )?;
        run.activity = self.query_all(
            "SELECT time, level, step, chapter_id, text FROM \
             (SELECT id, time, level, step, chapter_id, text FROM ws_workflow_log \
              WHERE run_id = ?1 ORDER BY id DESC LIMIT ?2) \
             ORDER BY id",
            params![run_id, ACTIVITY_LIMIT as i64],
            row_to_log,
        )?;
        Ok(Some(run))
    }

    pub fn cells(&self, run_id: i64) -> rusqlite::Result<Vec<CellRecord>> {
        self.query_all(
            &format!(
                "SELECT {CELL_COLUMNS} FROM ws_workflow_cells WHERE run_id = ?1 \
                 ORDER BY (SELECT seq FROM ws_workflow_chapters h \
                           WHERE h.run_id = ws_workflow_cells.run_id \
                             AND h.chapter_id = ws_workflow_cells.chapter_id)"
            ),
            [run_id],
            row_to_cell,
        )
    }

    pub fn cell(
        &self,
        run_id: i64,
        chapter_id: &str,
        step: WorkflowStep,
    ) -> rusqlite::Result<Option<CellRecord>> {
        self.conn
            .query_row(
                &format!(
                    "SELECT {CELL_COLUMNS} FROM ws_workflow_cells \
                     WHERE run_id = ?1 AND chapter_id = ?2 AND step = ?3"
                ),
                params![run_id, chapter_id, step.as_str()],
                row_to_cell,
            )
            .optional()
    }

    pub fn save_cell(&self, run_id: i64, cell: &CellRecord, now: &str) -> rusqlite::Result<()> {
        let output = cell.output.as_ref().map(to_json).transpose()?;
        let transaction = self.conn.unchecked_transaction()?;
        transaction.execute(
            "UPDATE ws_workflow_cells \
             SET state = ?4, progress = ?5, note = ?6, attempts = ?7, wait_reason = ?8, \
                 pipeline_id = ?9, feedback = ?10, output = ?11 \
             WHERE run_id = ?1 AND chapter_id = ?2 AND step = ?3",
            params![
                run_id,
                cell.chapter_id,
                cell.step.as_str(),
                cell.state.as_str(),
                cell.progress,
                cell.note,
                cell.attempts,
                cell.wait_reason.map(WaitReason::as_str),
                cell.pipeline_id,
                to_json(&cell.feedback)?,
                output
            ],
        )?;
        touch_run(&transaction, run_id, now)?;
        transaction.commit()
    }

    pub fn save_run(
        &self,
        run_id: i64,
        status: RunStatus,
        order: RunOrder,
        now: &str,
    ) -> rusqlite::Result<()> {
        self.conn.execute(
            "UPDATE ws_workflow_runs SET status = ?2, run_order = ?3, updated_at = ?4 \
             WHERE id = ?1",
            params![run_id, status.as_str(), order.as_str(), now],
        )?;
        Ok(())
    }

    pub fn set_priority(
        &self,
        run_id: i64,
        chapter_id: &str,
        priority: i64,
    ) -> rusqlite::Result<()> {
        self.conn.execute(
            "UPDATE ws_workflow_chapters SET priority = ?3 WHERE run_id = ?1 AND chapter_id = ?2",
            params![run_id, chapter_id, priority],
        )?;
        Ok(())
    }

    pub fn insert_checks(
        &self,
        run_id: i64,
        chapter_id: &str,
        step: WorkflowStep,
        attempt: u32,
        checks: &[WorkflowCheck],
        now: &str,
    ) -> rusqlite::Result<()> {
        let transaction = self.conn.unchecked_transaction()?;
        for check in checks {
            transaction.execute(
                "INSERT INTO ws_workflow_checks \
                 (run_id, chapter_id, step, attempt, layer, pass, score, issues, created_at) \
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                params![
                    run_id,
                    chapter_id,
                    step.as_str(),
                    attempt,
                    check.layer.as_str(),
                    check.pass,
                    check.score,
                    to_json(&check.issues)?,
                    now
                ],
            )?;
        }
        transaction.commit()
    }

    pub fn delete_checks(
        &self,
        run_id: i64,
        chapter_id: &str,
        step: WorkflowStep,
    ) -> rusqlite::Result<()> {
        self.conn.execute(
            "DELETE FROM ws_workflow_checks              WHERE run_id = ?1 AND chapter_id = ?2 AND step = ?3",
            params![run_id, chapter_id, step.as_str()],
        )?;
        Ok(())
    }

    pub fn insert_deliverable(
        &self,
        run_id: i64,
        chapter_id: &str,
        step: WorkflowStep,
        summary: &str,
        reference: &serde_json::Value,
        now: &str,
    ) -> rusqlite::Result<i64> {
        self.conn.execute(
            "INSERT INTO ws_workflow_deliverables (run_id, chapter_id, step, summary, ref, saved_at) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                run_id,
                chapter_id,
                step.as_str(),
                summary,
                to_json(reference)?,
                now
            ],
        )?;
        Ok(self.conn.last_insert_rowid())
    }

    pub fn insert_review(
        &self,
        run_id: i64,
        chapter_id: &str,
        step: WorkflowStep,
        summary: &str,
        checks: &[WorkflowCheck],
        now: &str,
    ) -> rusqlite::Result<i64> {
        self.conn.execute(
            "INSERT INTO ws_workflow_reviews (run_id, chapter_id, step, summary, checks, created_at) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                run_id,
                chapter_id,
                step.as_str(),
                summary,
                to_json(checks)?,
                now
            ],
        )?;
        Ok(self.conn.last_insert_rowid())
    }

    pub fn open_review(
        &self,
        run_id: i64,
        review_id: i64,
    ) -> rusqlite::Result<Option<WorkflowReview>> {
        self.find_open_review("id = ?2", params![run_id, review_id])
    }

    pub fn open_review_of(
        &self,
        run_id: i64,
        chapter_id: &str,
        step: WorkflowStep,
    ) -> rusqlite::Result<Option<WorkflowReview>> {
        self.find_open_review(
            "chapter_id = ?2 AND step = ?3",
            params![run_id, chapter_id, step.as_str()],
        )
    }

    pub fn close_review(
        &self,
        review_id: i64,
        decision: ReviewDecision,
        now: &str,
    ) -> rusqlite::Result<()> {
        self.conn.execute(
            "UPDATE ws_workflow_reviews SET decision = ?2, resolved_at = ?3 WHERE id = ?1",
            params![review_id, decision.as_str(), now],
        )?;
        Ok(())
    }

    pub fn append_log(&self, run_id: i64, entry: &WorkflowLogEntry) -> rusqlite::Result<()> {
        self.conn.execute(
            "INSERT INTO ws_workflow_log (run_id, time, level, step, chapter_id, text) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                run_id,
                entry.time,
                entry.level.as_str(),
                entry.step.map(WorkflowStep::as_str),
                entry.chapter_id,
                entry.text
            ],
        )?;
        Ok(())
    }

    fn query_all<T, P: Params>(
        &self,
        sql: &str,
        params: P,
        map: fn(&Row) -> rusqlite::Result<T>,
    ) -> rusqlite::Result<Vec<T>> {
        let mut statement = self.conn.prepare(sql)?;
        let rows = statement.query_map(params, map)?;
        rows.collect()
    }

    fn find_run(&self, run_id: i64) -> rusqlite::Result<Option<WorkflowRun>> {
        self.conn
            .query_row(
                &format!("SELECT {RUN_COLUMNS} FROM ws_workflow_runs WHERE id = ?1"),
                [run_id],
                row_to_run,
            )
            .optional()
    }

    fn find_open_review(
        &self,
        condition: &str,
        params: impl Params,
    ) -> rusqlite::Result<Option<WorkflowReview>> {
        self.conn
            .query_row(
                &format!(
                    "SELECT {REVIEW_COLUMNS} FROM ws_workflow_reviews \
                     WHERE run_id = ?1 AND decision IS NULL AND {condition} \
                     ORDER BY id LIMIT 1"
                ),
                params,
                row_to_review,
            )
            .optional()
    }

    fn assemble_cell(&self, run_id: i64, record: CellRecord) -> rusqlite::Result<WorkflowCell> {
        let checks = self.query_all(
            "SELECT layer, pass, score, issues FROM ws_workflow_checks \
             WHERE run_id = ?1 AND chapter_id = ?2 AND step = ?3 AND attempt = ?4 ORDER BY id",
            params![
                run_id,
                record.chapter_id,
                record.step.as_str(),
                record.attempts
            ],
            row_to_check,
        )?;
        Ok(WorkflowCell {
            chapter_id: record.chapter_id,
            step: record.step,
            state: record.state,
            progress: record.progress,
            note: record.note,
            attempts: record.attempts,
            wait_reason: record.wait_reason,
            pipeline_id: record.pipeline_id,
            checks,
        })
    }
}

fn insert_chapter(
    conn: &Connection,
    run_id: i64,
    chapter: &WorkflowChapter,
) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO ws_workflow_chapters (run_id, chapter_id, seq, title, priority) \
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![
            run_id,
            chapter.id,
            chapter.seq,
            chapter.title,
            chapter.priority
        ],
    )?;
    Ok(())
}

fn insert_queued_cell(
    conn: &Connection,
    run_id: i64,
    chapter_id: &str,
    step: WorkflowStep,
) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO ws_workflow_cells (run_id, chapter_id, step, state, attempts, feedback) \
         VALUES (?1, ?2, ?3, ?4, 0, '[]')",
        params![
            run_id,
            chapter_id,
            step.as_str(),
            CellState::Queued.as_str()
        ],
    )?;
    Ok(())
}

fn touch_run(conn: &Connection, run_id: i64, now: &str) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE ws_workflow_runs SET updated_at = ?2 WHERE id = ?1",
        params![run_id, now],
    )?;
    Ok(())
}

fn sort_cells(records: &mut [CellRecord], chapters: &[WorkflowChapter], steps: &[WorkflowStep]) {
    records.sort_by_cached_key(|record| {
        (
            chapters
                .iter()
                .position(|chapter| chapter.id == record.chapter_id),
            steps.iter().position(|step| *step == record.step),
        )
    });
}

fn conversion_failure(
    index: usize,
    error: impl Into<Box<dyn std::error::Error + Send + Sync>>,
) -> rusqlite::Error {
    rusqlite::Error::FromSqlConversionFailure(index, Type::Text, error.into())
}

fn to_json<T: Serialize + ?Sized>(value: &T) -> rusqlite::Result<String> {
    serde_json::to_string(value)
        .map_err(|error| rusqlite::Error::ToSqlConversionFailure(error.into()))
}

fn parse_json<T: DeserializeOwned>(index: usize, text: &str) -> rusqlite::Result<T> {
    serde_json::from_str(text).map_err(|error| conversion_failure(index, error))
}

fn parse_enum<T>(index: usize, text: &str, parse: fn(&str) -> Option<T>) -> rusqlite::Result<T> {
    parse(text).ok_or_else(|| conversion_failure(index, format!("unknown value '{text}'")))
}

fn row_enum<T>(row: &Row, index: usize, parse: fn(&str) -> Option<T>) -> rusqlite::Result<T> {
    let text: String = row.get(index)?;
    parse_enum(index, &text, parse)
}

fn row_opt_enum<T>(
    row: &Row,
    index: usize,
    parse: fn(&str) -> Option<T>,
) -> rusqlite::Result<Option<T>> {
    let text: Option<String> = row.get(index)?;
    text.map(|text| parse_enum(index, &text, parse)).transpose()
}

fn row_json<T: DeserializeOwned>(row: &Row, index: usize) -> rusqlite::Result<T> {
    let text: String = row.get(index)?;
    parse_json(index, &text)
}

fn row_opt_json<T: DeserializeOwned>(row: &Row, index: usize) -> rusqlite::Result<Option<T>> {
    let text: Option<String> = row.get(index)?;
    text.map(|text| parse_json(index, &text)).transpose()
}

fn row_to_run(row: &Row) -> rusqlite::Result<WorkflowRun> {
    Ok(WorkflowRun {
        id: row.get(0)?,
        project_id: row.get(1)?,
        template: row_enum(row, 2, WorkflowTemplate::parse)?,
        mode: row_enum(row, 3, WorkflowMode::parse)?,
        order: row_enum(row, 4, RunOrder::parse)?,
        status: row_enum(row, 5, RunStatus::parse)?,
        beat_seconds: row.get(6)?,
        max_attempts: row.get(7)?,
        steps: row_json(row, 8)?,
        gates: row_json(row, 9)?,
        created_at: row.get(10)?,
        updated_at: row.get(11)?,
        narration: row_enum(row, 12, Narration::parse)?,
        heading: row.get(13)?,
        pause: row.get(14)?,
        chapters: Vec::new(),
        cells: Vec::new(),
        deliverables: Vec::new(),
        reviews: Vec::new(),
        activity: Vec::new(),
    })
}

fn row_to_chapter(row: &Row) -> rusqlite::Result<WorkflowChapter> {
    Ok(WorkflowChapter {
        id: row.get(0)?,
        seq: row.get(1)?,
        title: row.get(2)?,
        priority: row.get(3)?,
    })
}

fn row_to_cell(row: &Row) -> rusqlite::Result<CellRecord> {
    Ok(CellRecord {
        chapter_id: row.get(0)?,
        step: row_enum(row, 1, WorkflowStep::parse)?,
        state: row_enum(row, 2, CellState::parse)?,
        progress: row.get(3)?,
        note: row.get(4)?,
        attempts: row.get(5)?,
        wait_reason: row_opt_enum(row, 6, WaitReason::parse)?,
        pipeline_id: row.get(7)?,
        feedback: row_json(row, 8)?,
        output: row_opt_json(row, 9)?,
    })
}

fn row_to_check(row: &Row) -> rusqlite::Result<WorkflowCheck> {
    Ok(WorkflowCheck {
        layer: row_enum(row, 0, CheckLayer::parse)?,
        pass: row.get(1)?,
        score: row.get(2)?,
        issues: row_json(row, 3)?,
    })
}

fn row_to_deliverable(row: &Row) -> rusqlite::Result<WorkflowDeliverable> {
    Ok(WorkflowDeliverable {
        id: row.get(0)?,
        chapter_id: row.get(1)?,
        step: row_enum(row, 2, WorkflowStep::parse)?,
        summary: row.get(3)?,
        saved_at: row.get(4)?,
    })
}

fn row_to_review(row: &Row) -> rusqlite::Result<WorkflowReview> {
    Ok(WorkflowReview {
        id: row.get(0)?,
        chapter_id: row.get(1)?,
        step: row_enum(row, 2, WorkflowStep::parse)?,
        summary: row.get(3)?,
        checks: row_json(row, 4)?,
        created_at: row.get(5)?,
    })
}

fn row_to_log(row: &Row) -> rusqlite::Result<WorkflowLogEntry> {
    Ok(WorkflowLogEntry {
        time: row.get(0)?,
        level: row_enum(row, 1, LogLevel::parse)?,
        step: row_opt_enum(row, 2, WorkflowStep::parse)?,
        chapter_id: row.get(3)?,
        text: row.get(4)?,
    })
}
