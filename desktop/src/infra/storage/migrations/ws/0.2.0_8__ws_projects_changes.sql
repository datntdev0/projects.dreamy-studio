ALTER TABLE ws_projects ADD COLUMN art_style TEXT NOT NULL DEFAULT '';
ALTER TABLE ws_projects DROP COLUMN modules;
