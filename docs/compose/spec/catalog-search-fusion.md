# Catalog search fusion

The Orama adapter combines its results with the caller's existing Catalog substring matcher over the same verified documents, without another legacy JSON fetch. Deduplicate by canonical key and preserve best match tier and existing ordering. Exact-title priority remains. Within a tier retain native Orama scores; substring-only nontitle results use zero, without score addition or competing fixed legacy scores.

Original-language fields/body use exact token equality with no edit-distance tolerance. Pinyin/initials retain prefix matching. Distinct query tokens must all match within one field. Use the official component extension at native `index.search`; do not apply the public exact option's ASCII word-boundary filter or duplicate tokenization/body scanning.

The pinned Orama patch counts each query token once even when several expanded terms match. Preserve scoring, threshold and persisted index shape, covering deployed browser and server entrypoints. Both matchers use existing NFKC normalization; the substring matcher retains its one-string semantics.

Report the actual `orama`/`substring` path. Engine failure retains sticky fallback; stale resources and cancellation do not trigger fallback, and zero results do not fetch more resources. Browser and Agent character/lore/fortune search share this owner. Update ranking fingerprints and generated revisions while preserving document/tokenizer/snapshot formats and identity/closure checks. Expired revision requests fail through existing resource handling. No new search mode, service or persistent contract is involved.
