// Only active objective rows belong in the evaluator. A legacy segment is its own identity.
export function relationVersion(r) {
  return {
    id:r.relation?.id ?? r.record_id, versionId:r.record_id,
    sourceRev:r.relation?.sourceRev ?? r.origin_rev ?? r.last_changed_rev ?? null,
    validFrom:r.valid_from, validTo:r.valid_to ?? null,
    from:r.subject_id, key:r.type_key, to:r.target_id,
    attributes:{...r.relation?.attributes}
  }
}

export function snapshot(rows) {
  const types = {}, values = {}, edges = {}, relations = []
  const ids = new Set()
  for (const r of rows) {
    if (r.kind === 'entity') types[r.record_id] = r.type_key
    if (r.kind !== 'fact' || r.holder_id != null) continue
    const {type_key:key,subject_id:subject} = r
    if (r.target_id != null) {
      const link = relationVersion(r)
      if (ids.has(link.id)) throw Error('E_CONFLICT')
      ids.add(link.id)
      relations.push(link)
      const pairs = edges[key] ??= []
      pairs.push([link.from,link.to])
    } else {
      const facts = values[subject] ??= {}
      if (Object.hasOwn(facts,key)) throw Error('E_CONFLICT')
      facts[key] = JSON.parse(r.payload)
    }
  }
  return {relations,wdl:{types,values,edges}}
}
