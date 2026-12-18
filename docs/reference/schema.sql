-- Singularity v0.1 逻辑模型的 SQLite 参考实现。每个连接都要开启外键。
PRAGMA foreign_keys = ON;

CREATE TABLE world (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  tick_unit TEXT NOT NULL
) STRICT;

-- 发布包与世界实际使用的完整定义分离。允许从空模型开始。
CREATE TABLE template_release (
  template_key TEXT NOT NULL,
  version TEXT NOT NULL,
  manifest TEXT NOT NULL CHECK (json_type(manifest) = 'object'),
  PRIMARY KEY (template_key, version)
) STRICT;

CREATE TABLE world_model (
  world_id TEXT NOT NULL REFERENCES world(id),
  id TEXT NOT NULL,
  parent_id TEXT,
  template_key TEXT,
  template_version TEXT,
  spec TEXT NOT NULL CHECK (json_type(spec) = 'object'),
  PRIMARY KEY (world_id, id),
  FOREIGN KEY (world_id, parent_id) REFERENCES world_model(world_id, id),
  FOREIGN KEY (template_key, template_version) REFERENCES template_release(template_key, version),
  CHECK ((template_key IS NULL) = (template_version IS NULL)),
  CHECK (parent_id IS NULL OR parent_id <> id)
) STRICT;

-- 新世界的首个分支从 NULL 开始。分叉时 fork_rev = head_rev = 来源版本。
CREATE TABLE branch (
  world_id TEXT NOT NULL REFERENCES world(id),
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('canon','sandbox')),
  fork_rev TEXT,
  head_rev TEXT,
  PRIMARY KEY (world_id, id),
  FOREIGN KEY (world_id, fork_rev) REFERENCES revision(world_id, id),
  FOREIGN KEY (world_id, head_rev) REFERENCES revision(world_id, id)
) STRICT;
CREATE UNIQUE INDEX one_canon ON branch(world_id) WHERE mode = 'canon';

-- 草案一经修改就产生新 id。存在对应 revision 即为已提交。
CREATE TABLE proposal (
  world_id TEXT NOT NULL,
  id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  base_rev TEXT,
  origin TEXT NOT NULL CHECK (origin IN ('author','assistant','simulation','import')),
  source TEXT NOT NULL CHECK (json_type(source) = 'object'),
  commands TEXT NOT NULL CHECK (json_type(commands) = 'array'),
  rejected_at TEXT,
  PRIMARY KEY (world_id, id),
  FOREIGN KEY (world_id, branch_id) REFERENCES branch(world_id, id),
  FOREIGN KEY (world_id, base_rev) REFERENCES revision(world_id, id)
) STRICT;

CREATE TABLE revision (
  world_id TEXT NOT NULL,
  id TEXT NOT NULL,
  proposal_id TEXT NOT NULL,
  parent_rev TEXT,
  model_id TEXT NOT NULL,
  tick INTEGER NOT NULL,
  approved_by TEXT NOT NULL CHECK (approved_by IN ('author','engine')),
  committed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (world_id, id),
  UNIQUE (world_id, proposal_id),
  FOREIGN KEY (world_id, proposal_id) REFERENCES proposal(world_id, id),
  FOREIGN KEY (world_id, parent_rev) REFERENCES revision(world_id, id),
  FOREIGN KEY (world_id, model_id) REFERENCES world_model(world_id, id)
) STRICT;

-- 校验和写入在同一个 BEGIN IMMEDIATE 事务。IS 可比较空的初始版本。
CREATE TRIGGER check_base BEFORE INSERT ON revision
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM proposal p JOIN branch b
      ON b.world_id = p.world_id AND b.id = p.branch_id
    WHERE p.world_id = NEW.world_id AND p.id = NEW.proposal_id
      AND p.rejected_at IS NULL
      AND p.base_rev IS NEW.parent_rev AND b.head_rev IS NEW.parent_rev
      AND (NEW.approved_by = 'author' OR
           (b.mode = 'sandbox' AND p.origin = 'simulation'))
  ) THEN RAISE(ABORT, 'invalid base or approval') END;
  SELECT CASE WHEN NEW.tick < (
    SELECT tick FROM revision WHERE world_id = NEW.world_id AND id = NEW.parent_rev
  ) THEN RAISE(ABORT, 'clock moved backwards') END;
END;

CREATE TRIGGER advance_head AFTER INSERT ON revision
BEGIN
  UPDATE branch SET head_rev = NEW.id
  WHERE world_id = NEW.world_id AND id = (
    SELECT branch_id FROM proposal WHERE world_id = NEW.world_id AND id = NEW.proposal_id
  );
END;

-- 每次只写被修改对象的完整新版本。record_id 标识一个实体、一个事实片段或一次事件。
-- payload 分别存实体展示数据、标量值或事件参数。引用、视角和时间独立成列。
CREATE TABLE record_version (
  world_id TEXT NOT NULL,
  rev TEXT NOT NULL,
  record_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('entity','fact','event','tombstone')),
  type_key TEXT,
  valid_from INTEGER,
  valid_to INTEGER,
  subject_id TEXT,
  target_id TEXT,
  holder_id TEXT,
  event_id TEXT,
  payload TEXT CHECK (payload IS NULL OR json_valid(payload)),
  PRIMARY KEY (world_id, rev, record_id),
  FOREIGN KEY (world_id, rev) REFERENCES revision(world_id, id),
  CHECK (valid_to IS NULL OR valid_to > valid_from),
  CHECK (kind = 'tombstone' OR (valid_from IS NOT NULL AND type_key IS NOT NULL)),
  CHECK (kind = 'fact' OR (subject_id IS NULL AND target_id IS NULL AND holder_id IS NULL)),
  CHECK (kind <> 'fact' OR (subject_id IS NOT NULL AND
         ((target_id IS NOT NULL) <> (payload IS NOT NULL)))),
  CHECK (kind <> 'event' OR (valid_to IS NULL AND payload IS NOT NULL)),
  CHECK (kind <> 'entity' OR payload IS NOT NULL)
) STRICT;
CREATE INDEX record_history ON record_version(world_id, record_id, rev);
