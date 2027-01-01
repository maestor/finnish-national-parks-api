CREATE TABLE performance_runs (
 id TEXT PRIMARY KEY, at TEXT NOT NULL, source TEXT NOT NULL, status TEXT NOT NULL,
 digest TEXT NOT NULL, summary TEXT NOT NULL, samples TEXT, desktop INTEGER, mobile INTEGER
);
CREATE INDEX performance_recent ON performance_runs(source, at DESC);
CREATE INDEX performance_time ON performance_runs(at DESC);
CREATE TABLE performance_dispatch (
 id INTEGER PRIMARY KEY CHECK(id=1), started INTEGER NOT NULL, state TEXT NOT NULL
);
