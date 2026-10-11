UPDATE ws_pipeline_tasks SET label = 'Render #' || chapter_id
WHERE label = '' AND pipeline_id IN (SELECT id FROM ws_pipeline_history WHERE kind = 'encoder');
UPDATE ws_pipeline_history SET kind = 'exporter', target = 'exporter' WHERE kind = 'encoder';
