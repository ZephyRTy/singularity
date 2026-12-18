-- 输入 $world, $rev, $tick。调用层先确认版本存在且 tick 不晚于该版本的世界时钟。
-- 先选当前祖先链上每个对象最近的修改，再判断时间。不然已关闭的旧片段会复活。
WITH RECURSIVE ancestry(id, depth) AS (
  SELECT id, 0 FROM revision WHERE world_id = $world AND id = $rev
  UNION ALL
  SELECT r.parent_rev, a.depth + 1 FROM ancestry a
  JOIN revision r ON r.world_id = $world AND r.id = a.id
  WHERE r.parent_rev IS NOT NULL
), ranked AS (
  SELECT v.*, row_number() OVER (PARTITION BY v.record_id ORDER BY a.depth) AS priority
  FROM ancestry a JOIN record_version v ON v.world_id = $world AND v.rev = a.id
)
SELECT record_id, kind, type_key, valid_from, valid_to, subject_id, target_id,
       holder_id, event_id, payload, rev AS last_changed_rev
FROM ranked
WHERE priority = 1 AND kind <> 'tombstone'
  AND valid_from <= $tick AND (valid_to IS NULL OR $tick < valid_to)
ORDER BY record_id;
