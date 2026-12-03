type Doc = Record<string, any>;
const getPath = (d: any, path: string): any => {
  let cur: any = d;
  for (const p of path.split('.')) {
    if (cur == null) return cur;
    cur = Array.isArray(cur) ? cur.map((x) => x?.[p]).flat() : cur[p];
  }
  return cur;
};
const match = (d: Doc, q: Doc): boolean =>
  Object.entries(q).every(([k, v]) => {
    if (k === '$or') return (v as Doc[]).some((x) => match(d, x));
    const val = k.includes('.') ? getPath(d, k) : d[k];
    if (v && typeof v === 'object' && '$regex' in v) {
      const re = new RegExp(v.$regex, (v as Doc).$options ?? '');
      return Array.isArray(val) ? val.some((x) => re.test(String(x))) : re.test(String(val));
    }
    if (v && typeof v === 'object' && '$in' in v) return v.$in.includes(val);
    if (v && typeof v === 'object' && '$nin' in v) return !v.$nin.includes(val);
    if (v && typeof v === 'object' && '$ne' in v) return val !== v.$ne;
    if (v && typeof v === 'object' && '$exists' in v) return (val !== undefined) === v.$exists;
    if (v && typeof v === 'object' && '$lt' in v) return val < v.$lt;
    if (v && typeof v === 'object' && '$lte' in v) return val <= v.$lte;
    if (v && typeof v === 'object' && '$gt' in v) return val > v.$gt;
    if (v && typeof v === 'object' && '$gte' in v) return val >= v.$gte;
    return val === v;
  });
class Col {
  rows: Doc[] = [];
  find(q: Doc = {}) {
    let r = this.rows.filter((d) => match(d, q));
    const c = {
      sort: (spec: Doc = {}) => {
        const [k, dir] = Object.entries(spec)[0] ?? ['', 1];
        if (k) r = [...r].sort((a, b) => (a[k] < b[k] ? -1 : a[k] > b[k] ? 1 : 0) * (dir === -1 ? -1 : 1));
        return c;
      },
      skip: (n: number) => { r = r.slice(n); return c; },
      limit: (n: number) => { r = r.slice(0, n); return c; },
      toArray: async () => r,
    };
    return c;
  }
  async findOne(q: Doc) { return this.rows.find((d) => match(d, q)) ?? null; }
  async insertOne(d: Doc) {
    if (d._id !== undefined && this.rows.some((x) => x._id === d._id)) throw new Error('E11000 duplicate key');
    this.rows.push({ ...d });
  }
  async updateMany(q: Doc, u: Doc) {
    const hit = this.rows.filter((x) => match(x, q));
    for (const d of hit) Object.assign(d, u.$set ?? {});
    return { modifiedCount: hit.length };
  }
  async countDocuments(q: Doc = {}) { return this.rows.filter((d) => match(d, q)).length; }
  async updateOne(q: Doc, u: Doc, o: Doc = {}) {
    const d = this.rows.find((x) => match(x, q));
    if (!d) {
      if (o.upsert) this.rows.push({ ...(q._id ? { _id: q._id } : {}), ...(u.$set ?? {}) });
      return { modifiedCount: 0 };
    }
    for (const [k, v] of Object.entries(u.$inc ?? {})) d[k] = (d[k] ?? 0) + (v as number);
    for (const k of Object.keys(u.$unset ?? {})) delete d[k];
    Object.assign(d, u.$set ?? {});
    return { modifiedCount: 1 };
  }
  async findOneAndUpdate(q: Doc, u: Doc, o: Doc = {}) {
    let d = this.rows.find((x) => match(x, q));
    if (!d) { if (!o.upsert) return null; d = { ...(q._id ? { _id: q._id } : {}) }; this.rows.push(d); }
    for (const [k, v] of Object.entries(u.$inc ?? {})) d[k] = (d[k] ?? 0) + (v as number);
    Object.assign(d, u.$set ?? {});
    return { value: d };
  }
  async deleteOne(q: Doc) { this.rows = this.rows.filter((d) => !match(d, q)); }
  async deleteMany(q: Doc = {}) { this.rows = this.rows.filter((d) => !match(d, q)); }
}
export function fakeDb() {
  const cols: Record<string, Col> = {};
  return { collection: (n: string) => (cols[n] ??= new Col()) } as any;
}
