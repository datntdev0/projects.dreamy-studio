ALTER TABLE ws_pipeline_tasks ADD COLUMN result TEXT NOT NULL DEFAULT '';
ALTER TABLE ws_pipeline_tasks ADD COLUMN checks TEXT NOT NULL DEFAULT '[]';
ALTER TABLE ws_pipeline_tasks ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ws_pipeline_tasks ADD COLUMN session TEXT NOT NULL DEFAULT '';
ALTER TABLE ws_pipeline_tasks ADD COLUMN label TEXT NOT NULL DEFAULT '';
ALTER TABLE ws_pipeline_tasks ADD COLUMN subtasks TEXT NOT NULL DEFAULT '[]';
ALTER TABLE ws_pipeline_tasks ADD COLUMN phase TEXT NOT NULL DEFAULT '';
