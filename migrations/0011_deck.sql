-- The two pages form one consistency boundary. A release is an immutable
-- snapshot, separate from the legacy editors and their v1 snapshot views.
CREATE TABLE site_switch (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  redesign_enabled INTEGER NOT NULL DEFAULT 0 CHECK (redesign_enabled IN (0,1)),
  commission_enabled INTEGER NOT NULL DEFAULT 0 CHECK (commission_enabled IN (0,1))
);
INSERT INTO site_switch(id) VALUES (1);

CREATE TABLE publish_versions (
  id TEXT PRIMARY KEY NOT NULL,
  revision INTEGER NOT NULL UNIQUE,
  snapshot TEXT NOT NULL CHECK (json_valid(snapshot) AND json_extract(snapshot,'$.schema_version') = 1),
  published_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE page_documents (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  revision INTEGER NOT NULL DEFAULT 0,
  draft TEXT NOT NULL CHECK (json_valid(draft)),
  published_id TEXT REFERENCES publish_versions(id),
  muted TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(muted))
);
INSERT INTO page_documents(id,draft) VALUES (1,'{"schema_version":1,"home":{},"software":{}}');

-- Read-only projections keep ordering inside the same version as the copy.
CREATE VIEW deck_published AS
SELECT v.snapshot, p.muted FROM page_documents p JOIN publish_versions v ON v.id=p.published_id;
CREATE VIEW deck_tracks AS
SELECT t.key AS position, t.value AS track FROM deck_published, json_each(snapshot,'$.home.tracks') t;
CREATE VIEW videos AS
SELECT v.key AS position, v.value AS video FROM deck_published, json_each(snapshot,'$.home.videos') v;
