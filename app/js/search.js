/* 搜索:懒加载索引(服务端 gzip),对查询做繁简双向变换后部分匹配 */
const Search = {
  books: null,        // 索引 {id, ce, juan, title, author, folder, chapters[]}
  promise: null,

  ensureIndex() {
    if (this.books) return Promise.resolve(this.books);
    if (!this.promise) {
      this.promise = fetch("data/index_" + CBETA_RELEASE.name + ".json")
        .then(r => {
          if (!r.ok) throw new Error("索引加载失败 HTTP " + r.status);
          return r.json();
        })
        .then(data => { this.books = data.books; return this.books; })
        .catch(err => { this.promise = null; throw err; });
    }
    return this.promise;
  },

  normalize(s) {
    return (s || "").normalize("NFKC")
      .replace(/[\s　·．.、,，。;；:：()（）'"“”‘’「」『』《》\[\]【】\-–—]/g, "")
      .toLowerCase();
  },

  /* 返回 [{book, score, hit:{field, parts:[起始,文本]}}] 按相关度降序 */
  async run(query) {
    const q = this.normalize(query);
    if (!q) return [];
    const books = await this.ensureIndex();

    /* 繁简变体:查询为简体时转成繁体再匹配(索引是繁体) */
    const variants = [q];
    if (window.OpenCC) {
      try {
        const t = s2t(q);
        if (t && t !== q) variants.push(t);
      } catch (e) {}
    }

    const results = [];
    for (const b of books) {
      const hit = scoreBook(b, variants);
      if (hit) results.push(hit);
    }
    results.sort((a, b) => b.score - a.score || (a.book.id < b.book.id ? -1 : 1));
    return results;
  }
};

/* 顺序子序列匹配:查询字符按顺序(允许间隔)出现在目标中。如"法华"→"妙法蓮華經" */
function isSubseq(target, q) {
  let ti = 0;
  for (let i = 0; i < q.length; i++) {
    ti = target.indexOf(q[i], ti);
    if (ti < 0) return false;
    ti++;
  }
  return true;
}

/* 对单本书打分。返回最高分的命中点或 null。 */
function scoreBook(b, variants) {
  const title = b.title;
  const author = b.author;
  let best = null;

  for (const q of variants) {
    /* 经号 */
    const id = b.id.toLowerCase();
    if (q.length >= 2) {
      if (id === q) return { book: b, score: 110, hit: { field: "id", pos: 0, len: id.length, q } };
      if (id.startsWith(q)) {
        if (!best || best.score < 100) best = { book: b, score: 100, hit: { field: "id", pos: 0, len: q.length, q } };
      } else if (id.includes(q)) {
        if (!best || best.score < 60) best = { book: b, score: 60, hit: { field: "id", pos: id.indexOf(q), len: q.length, q } };
      }
    }

    /* 经名 */
    if (title) {
      if (title === q && (!best || best.score < 95))
        best = { book: b, score: 95, hit: { field: "title", pos: 0, len: q.length, q } };
      else if (title.startsWith(q) && (!best || best.score < 75))
        best = { book: b, score: 75, hit: { field: "title", pos: 0, len: q.length, q } };
      else if (title.includes(q) && (!best || best.score < 50))
        best = { book: b, score: 50, hit: { field: "title", pos: title.indexOf(q), len: q.length, q } };
    }

    /* 作者 */
    if (author && author.includes(q) && (!best || best.score < 30))
      best = { book: b, score: 30, hit: { field: "author", pos: author.indexOf(q), len: q.length, q } };

    /* 章节名:取第一个命中,得分 20+ */
    if (b.chapters && b.chapters.length && q.length >= 2) {
      for (const c of b.chapters) {
        if (c.t && c.t.includes(q) && (!best || best.score < 20)) {
          best = { book: b, score: 20, hit: { field: "chapter", pos: c.t.indexOf(q), len: q.length, ch: c.t, q } };
          break;
        }
      }
    }

    /* 顺序子序列(部分+部分):经名 30 / 作者 15 / 章节 10,低于连续包含 */
    if (q.length >= 2) {
      if (title && isSubseq(title, q) && (!best || best.score < 30)) {
        best = { book: b, score: 30, hit: { field: "title", pos: title.indexOf(q[0]), len: q.length, q, subseq: true } };
      }
      if (author && isSubseq(author, q) && (!best || best.score < 15)) {
        best = { book: b, score: 15, hit: { field: "author", pos: author.indexOf(q[0]), len: q.length, q, subseq: true } };
      }
      if (b.chapters && b.chapters.length && (!best || best.score < 10)) {
        for (const c of b.chapters) {
          if (c.t && isSubseq(c.t, q)) {
            best = { book: b, score: 10, hit: { field: "chapter", pos: c.t.indexOf(q[0]), len: q.length, ch: c.t, q, subseq: true } };
            break;
          }
        }
      }
    }
  }
  return best;
}
