// Natural-language inference in the browser or in Node. The text you check is not uploaded;
// only the public model files are downloaded, once.
export const MODEL = 'Xenova/nli-deberta-v3-xsmall';

export async function loadModel({ transformers, onProgress, device, threads } = {}) {
  const { AutoTokenizer, AutoModelForSequenceClassification } = transformers;
  const options = { dtype: 'q8', progress_callback: onProgress };
  if (device) options.device = device;
  if (threads) options.session_options = { intraOpNumThreads: threads };
  const [tokenizer, model] = await Promise.all([
    AutoTokenizer.from_pretrained(MODEL), AutoModelForSequenceClassification.from_pretrained(MODEL, options),
  ]);
  const labels = model.config.id2label, seen = new Map();
  return async (premise, hypothesis) => {
    const key = premise + '\u0000' + hypothesis;
    if (seen.has(key)) return seen.get(key);
    const { logits } = await model(await tokenizer(premise, { text_pair: hypothesis, truncation: true }));
    const raw = Array.from(logits.data), top = Math.max(...raw), e = raw.map(x => Math.exp(x - top)), total = e.reduce((a, b) => a + b, 0);
    const result = Object.fromEntries(e.map((x, i) => [labels[i].toLowerCase(), x / total]));
    seen.set(key, result);
    return result;
  };
}
