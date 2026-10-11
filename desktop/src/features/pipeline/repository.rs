use crate::features::pipeline::models::JobOwner;
use crate::features::pipeline::models::LogLevel;
use crate::features::pipeline::models::PipelineLogEntry;
use crate::features::pipeline::models::PipelineSnapshot;
use crate::features::pipeline::models::PipelineStatus;
use crate::features::pipeline::models::PipelineSubtask;
use crate::features::pipeline::models::PipelineTask;
use crate::features::pipeline::models::RunPhase;
use crate::features::pipeline::models::TaskReport;
use crate::features::pipeline::models::TaskRequest;
use crate::features::pipeline::models::TaskStatus;
use rusqlite::Connection;
use rusqlite::OptionalExtension;
use rusqlite::Row;
use rusqlite::params;

const HISTORY_COLUMNS: &str = "id, novel_id, project_id, kind, target, status, total, done, \
     failed, created_at, started_at, finished_at, params";
const TASK_COLUMNS: &str = "id, chapter_id, segment_id, passage, status, progress, error, started_at, finished_at, result, \
     checks, attempts, session, label, subtasks, phase";

pub struct PipelineRepository<'a> {
    conn: &'a Connection,
}

impl<'a> PipelineRepository<'a> {
    pub fn new(conn: &'a Connection) -> Self {
        Self { conn }
    }

    pub fn insert_pipeline(
        &self,
        owner: JobOwner,
        kind: &str,
        target: &str,
        status: PipelineStatus,
        tasks: &[TaskRequest],
        now: &str,
    ) -> rusqlite::Result<i64> {
        let started = (status == PipelineStatus::Running).then_some(now);
        let transaction = self.conn.unchecked_transaction()?;
        transaction.execute(
            "INSERT INTO ws_pipeline_history \
             (novel_id, project_id, kind, target, status, total, created_at, started_at) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                owner.novel_id(),
                owner.project_id(),
                kind,
                target,
                status.as_str(),
                tasks.len() as i64,
                now,
                started
            ],
        )?;
        let pipeline_id = transaction.last_insert_rowid();
        for task in tasks {
            transaction.execute(
                "INSERT INTO ws_pipeline_tasks \
                 (pipeline_id, chapter_id, segment_id, passage, status, label, subtasks) \
                 VALUES (?1, ?2, ?3, ?4, 'queued', ?5, ?6)",
                params![
                    pipeline_id,
                    task.chapter_id,
                    task.segment_id,
                    task.passage.map(|passage| passage as i64),
                    task.label,
                    subtasks_json(
                        &task
                            .subtasks
                            .iter()
                            .map(PipelineSubtask::queued)
                            .collect::<Vec<_>>()
                    )
                ],
            )?;
        }
        transaction.commit()?;
        Ok(pipeline_id)
    }

    pub fn set_params(&self, id: i64, params: &serde_json::Value) -> rusqlite::Result<()> {
        self.conn.execute(
            "UPDATE ws_pipeline_history SET params = ?2 WHERE id = ?1",
            params![id, params.to_string()],
        )?;
        Ok(())
    }

    pub fn snapshot(&self, id: i64) -> rusqlite::Result<Option<PipelineSnapshot>> {
        self.conn
            .query_row(
                &format!("SELECT {HISTORY_COLUMNS} FROM ws_pipeline_history WHERE id = ?1"),
                [id],
                row_to_snapshot,
            )
            .optional()
            .and_then(|snapshot| self.with_tasks(snapshot))
    }

    pub fn task(&self, task_id: i64) -> rusqlite::Result<Option<PipelineTask>> {
        self.conn
            .query_row(
                &format!("SELECT {TASK_COLUMNS} FROM ws_pipeline_tasks WHERE id = ?1"),
                [task_id],
                row_to_task,
            )
            .optional()
    }

    pub fn set_task_running(&self, task_id: i64, now: &str) -> rusqlite::Result<()> {
        self.conn.execute(
            "UPDATE ws_pipeline_tasks SET status = 'running', started_at = ?2, progress = 0, \
             phase = '' WHERE id = ?1",
            params![task_id, now],
        )?;
        Ok(())
    }

    pub fn set_task_progress(&self, task_id: i64, progress: u8) -> rusqlite::Result<()> {
        self.conn.execute(
            "UPDATE ws_pipeline_tasks SET progress = ?2 WHERE id = ?1",
            params![task_id, progress],
        )?;
        Ok(())
    }

    pub fn finish_task(
        &self,
        task_id: i64,
        status: TaskStatus,
        error: &str,
        now: &str,
    ) -> rusqlite::Result<()> {
        self.conn.execute(
            "UPDATE ws_pipeline_tasks SET status = ?2, error = ?3, finished_at = ?4, phase = '', \
             progress = CASE WHEN ?2 = 'completed' THEN 100 ELSE progress END WHERE id = ?1",
            params![task_id, status.as_str(), error, now],
        )?;
        Ok(())
    }

    pub fn set_task_phase(&self, task_id: i64, phase: Option<RunPhase>) -> rusqlite::Result<()> {
        self.conn.execute(
            "UPDATE ws_pipeline_tasks SET phase = ?2 WHERE id = ?1",
            params![task_id, phase.map_or("", RunPhase::as_str)],
        )?;
        Ok(())
    }

    pub fn set_task_subtasks(
        &self,
        task_id: i64,
        subtasks: &[PipelineSubtask],
    ) -> rusqlite::Result<()> {
        self.conn.execute(
            "UPDATE ws_pipeline_tasks SET subtasks = ?2 WHERE id = ?1",
            params![task_id, subtasks_json(subtasks)],
        )?;
        Ok(())
    }

    pub fn set_task_report(&self, task_id: i64, report: &TaskReport) -> rusqlite::Result<()> {
        let checks = serde_json::to_string(&report.checks).unwrap_or_else(|_| "[]".to_string());
        self.conn.execute(
            "UPDATE ws_pipeline_tasks SET result = ?2, checks = ?3, attempts = ?4, session = ?5 \
             WHERE id = ?1",
            params![
                task_id,
                report.result,
                checks,
                report.attempts,
                report.session
            ],
        )?;
        Ok(())
    }

    pub fn insert_log(
        &self,
        pipeline_id: i64,
        task_id: Option<i64>,
        level: LogLevel,
        text: &str,
        now: &str,
    ) -> rusqlite::Result<()> {
        self.conn.execute(
            "INSERT INTO ws_pipeline_logs (pipeline_id, task_id, time, level, text) \
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![pipeline_id, task_id, now, level.as_str(), text],
        )?;
        Ok(())
    }

    pub fn list_logs(
        &self,
        pipeline_id: i64,
        after: i64,
        limit: i64,
    ) -> rusqlite::Result<Vec<PipelineLogEntry>> {
        let mut statement = self.conn.prepare(
            "SELECT id, task_id, time, level, text FROM ws_pipeline_logs \
             WHERE pipeline_id = ?1 AND id > ?2 ORDER BY id LIMIT ?3",
        )?;
        statement
            .query_map(params![pipeline_id, after, limit], row_to_log)?
            .collect()
    }

    pub fn mark_pipeline_running(&self, id: i64, now: &str) -> rusqlite::Result<()> {
        self.conn.execute(
            "UPDATE ws_pipeline_history SET status = 'running', started_at = ?2 \
             WHERE id = ?1 AND status = 'queued'",
            params![id, now],
        )?;
        Ok(())
    }

    pub fn finish_pipeline(
        &self,
        id: i64,
        status: PipelineStatus,
        done: i64,
        failed: i64,
        now: &str,
    ) -> rusqlite::Result<()> {
        self.conn.execute(
            "UPDATE ws_pipeline_history SET status = ?2, done = ?3, failed = ?4, finished_at = ?5 \
             WHERE id = ?1",
            params![id, status.as_str(), done, failed, now],
        )?;
        Ok(())
    }

    pub fn list_history(
        &self,
        owner: Option<JobOwner>,
        limit: i64,
    ) -> rusqlite::Result<Vec<PipelineSnapshot>> {
        let mut statement = self.conn.prepare(&format!(
            "SELECT {HISTORY_COLUMNS} FROM ws_pipeline_history \
             WHERE (?1 IS NULL OR novel_id = ?1) AND (?2 IS NULL OR project_id = ?2) \
             ORDER BY id DESC LIMIT ?3"
        ))?;
        let novel_id = owner.and_then(JobOwner::novel_id);
        let project_id = owner.and_then(JobOwner::project_id);
        let snapshots = statement
            .query_map(params![novel_id, project_id, limit], row_to_snapshot)?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        snapshots
            .into_iter()
            .map(|snapshot| self.with_tasks(Some(snapshot)))
            .collect::<rusqlite::Result<Vec<_>>>()
            .map(|snapshots| snapshots.into_iter().flatten().collect())
    }

    pub fn clear_history(&self) -> rusqlite::Result<usize> {
        let transaction = self.conn.unchecked_transaction()?;
        transaction.execute(
            "DELETE FROM ws_pipeline_logs WHERE pipeline_id IN \
             (SELECT id FROM ws_pipeline_history WHERE status NOT IN ('running', 'queued'))",
            [],
        )?;
        transaction.execute(
            "DELETE FROM ws_pipeline_tasks WHERE pipeline_id IN              (SELECT id FROM ws_pipeline_history WHERE status NOT IN ('running', 'queued'))",
            [],
        )?;
        let removed = transaction.execute(
            "DELETE FROM ws_pipeline_history WHERE status NOT IN ('running', 'queued')",
            [],
        )?;
        transaction.commit()?;
        Ok(removed)
    }

    pub fn cancel_orphans(&self, now: &str) -> rusqlite::Result<usize> {
        let transaction = self.conn.unchecked_transaction()?;
        let changed = transaction.execute(
            "UPDATE ws_pipeline_history SET status = 'cancelled', finished_at = ?1 \
             WHERE status IN ('running', 'queued')",
            [now],
        )?;
        transaction.execute(
            "UPDATE ws_pipeline_tasks SET status = 'cancelled', finished_at = ?1 \
             WHERE status IN ('queued', 'running')",
            [now],
        )?;
        transaction.commit()?;
        Ok(changed)
    }

    fn with_tasks(
        &self,
        snapshot: Option<PipelineSnapshot>,
    ) -> rusqlite::Result<Option<PipelineSnapshot>> {
        match snapshot {
            Some(mut snapshot) => {
                snapshot.tasks = self.tasks(snapshot.id)?;
                Ok(Some(snapshot))
            }
            None => Ok(None),
        }
    }

    fn tasks(&self, pipeline_id: i64) -> rusqlite::Result<Vec<PipelineTask>> {
        let mut statement = self.conn.prepare(&format!(
            "SELECT {TASK_COLUMNS} FROM ws_pipeline_tasks WHERE pipeline_id = ?1 ORDER BY id"
        ))?;
        statement.query_map([pipeline_id], row_to_task)?.collect()
    }
}

fn row_to_snapshot(row: &Row<'_>) -> rusqlite::Result<PipelineSnapshot> {
    let status: String = row.get(5)?;
    Ok(PipelineSnapshot {
        id: row.get(0)?,
        novel_id: row.get(1)?,
        project_id: row.get(2)?,
        kind: row.get(3)?,
        target: row.get(4)?,
        status: PipelineStatus::parse(&status).ok_or(rusqlite::Error::InvalidQuery)?,
        total: row.get(6)?,
        done: row.get(7)?,
        failed: row.get(8)?,
        created_at: row.get(9)?,
        started_at: row.get(10)?,
        finished_at: row.get(11)?,
        params: serde_json::from_str(&row.get::<_, String>(12)?).unwrap_or_default(),
        tasks: Vec::new(),
    })
}

fn row_to_log(row: &Row<'_>) -> rusqlite::Result<PipelineLogEntry> {
    let level: String = row.get(3)?;
    Ok(PipelineLogEntry {
        id: row.get(0)?,
        task_id: row.get(1)?,
        time: row.get(2)?,
        level: LogLevel::parse(&level),
        text: row.get(4)?,
    })
}

fn row_to_task(row: &Row<'_>) -> rusqlite::Result<PipelineTask> {
    let status: String = row.get(4)?;
    Ok(PipelineTask {
        id: row.get(0)?,
        chapter_id: row.get(1)?,
        segment_id: row.get(2)?,
        passage: row
            .get::<_, Option<i64>>(3)?
            .map(|passage| passage as usize),
        status: TaskStatus::parse(&status).ok_or(rusqlite::Error::InvalidQuery)?,
        progress: row.get(5)?,
        error: row.get(6)?,
        started_at: row.get(7)?,
        finished_at: row.get(8)?,
        result: row.get(9)?,
        checks: serde_json::from_str(&row.get::<_, String>(10)?).unwrap_or_default(),
        attempts: row.get(11)?,
        session: row.get(12)?,
        label: row.get(13)?,
        subtasks: serde_json::from_str(&row.get::<_, String>(14)?).unwrap_or_default(),
        phase: RunPhase::parse(&row.get::<_, String>(15)?),
    })
}

fn subtasks_json(subtasks: &[PipelineSubtask]) -> String {
    serde_json::to_string(subtasks).unwrap_or_else(|_| "[]".to_string())
}
