ALTER TABLE ws_pipeline_history ADD COLUMN params TEXT NOT NULL DEFAULT '{}';
ALTER TABLE ws_pipeline_tasks ADD COLUMN session TEXT NOT NULL DEFAULT '';
