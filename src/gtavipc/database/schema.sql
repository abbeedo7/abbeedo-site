CREATE TABLE metrics (singleton INTEGER PRIMARY KEY CHECK(singleton=1), visits INTEGER NOT NULL DEFAULT 0, visitors INTEGER NOT NULL DEFAULT 0, downloaders INTEGER NOT NULL DEFAULT 0, game INTEGER NOT NULL DEFAULT 0, launcher INTEGER NOT NULL DEFAULT 0, runner INTEGER NOT NULL DEFAULT 0);
--> statement-breakpoint
CREATE TABLE visitors (id TEXT PRIMARY KEY, last_visit INTEGER NOT NULL) WITHOUT ROWID;
--> statement-breakpoint
CREATE TABLE deliveries (visitor TEXT NOT NULL, file TEXT NOT NULL CHECK(file IN ('game','launcher','runner')), last_request INTEGER NOT NULL, PRIMARY KEY(visitor,file)) WITHOUT ROWID;
--> statement-breakpoint
CREATE TABLE downloaders (visitor TEXT PRIMARY KEY) WITHOUT ROWID;
--> statement-breakpoint
CREATE TABLE quota (key TEXT PRIMARY KEY, window INTEGER NOT NULL, hits INTEGER NOT NULL) WITHOUT ROWID;
--> statement-breakpoint
CREATE INDEX quota_expiry ON quota(window);
--> statement-breakpoint
CREATE TRIGGER new_visitor AFTER INSERT ON visitors BEGIN
 INSERT INTO metrics(singleton,visits,visitors) VALUES(1,1,1) ON CONFLICT(singleton) DO UPDATE SET visits=visits+1,visitors=visitors+1;
END;
--> statement-breakpoint
CREATE TRIGGER return_visit AFTER UPDATE ON visitors BEGIN UPDATE metrics SET visits=visits+1 WHERE singleton=1; END;
--> statement-breakpoint
CREATE TRIGGER first_downloader AFTER INSERT ON downloaders BEGIN UPDATE metrics SET downloaders=downloaders+1 WHERE singleton=1; END;
--> statement-breakpoint
CREATE TRIGGER first_delivery AFTER INSERT ON deliveries BEGIN
 INSERT OR IGNORE INTO downloaders(visitor) VALUES(NEW.visitor);
 UPDATE metrics SET game=game+(NEW.file='game'),launcher=launcher+(NEW.file='launcher'),runner=runner+(NEW.file='runner') WHERE singleton=1;
END;
--> statement-breakpoint
CREATE TRIGGER repeat_delivery AFTER UPDATE ON deliveries BEGIN
 UPDATE metrics SET game=game+(NEW.file='game'),launcher=launcher+(NEW.file='launcher'),runner=runner+(NEW.file='runner') WHERE singleton=1;
END;
