type Doc = Record<string, any>;
const match = (d: Doc, q: Doc): boolean =>
  Object.entries(q).every(([k, v]) => {
    if (k === '$or') return (v as Doc[]).some((x) => match(d, x));
    if (v && typeof v === 'object' && '$in' in v) return v.$in.includes(d[k]);
    return d[k] === v;
  });
class Col {
  rows: Doc[] = [];
  find(q: Doc = {}) {
    const r = this.rows.filter((d) => match(d, q));
    const c = { sort: () => c, skip: () => c, limit: () => c, toArray: async () => r };
    return c;
  }
  async findOne(q: Doc) { return this.rows.find((d) => match(d, q)) ?? null; }
  async insertOne(d: Doc) { this.rows.push({ ...d }); }
  async countDocuments(q: Doc = {}) { return this.rows.filter((d) => match(d, q)).length; }
  async updateOne(q: Doc, u: Doc, o: Doc = {}) {
    const d = this.rows.find((x) => match(x, q));
    if (!d) {
      if (o.upsert) this.rows.push({ ...(q._id ? { _id: q._id } : {}), ...(u.$set ?? {}) });
      return { modifiedCount: 0 };
    }
    for (const [k, v] of Object.entries(u.$inc ?? {})) d[k] = (d[k] ?? 0) + (v as number);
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
