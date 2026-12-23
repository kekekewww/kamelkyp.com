-- This namespace is not part of the public media library. Never expose the
-- storage key or the per-object keys in snapshots, forms or API responses.
CREATE TABLE deck_audio (
  id TEXT PRIMARY KEY NOT NULL,
  storage_key TEXT NOT NULL UNIQUE,
  key_bytes TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
  duration_ms INTEGER NOT NULL CHECK (duration_ms > 0),
  waveform_json TEXT NOT NULL CHECK (json_valid(waveform_json) AND json_type(waveform_json) = 'array'),
  volume REAL NOT NULL CHECK (volume BETWEEN 0 AND 1),
  created_at TEXT NOT NULL
) STRICT;
