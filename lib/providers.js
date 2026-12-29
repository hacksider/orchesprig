import { Invalid } from '../public/graph.js';

function endpoint(value, label, localOnly) {
  if (!value) return '';
  const url = URL.parse(value);
  const local = url && ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname);
  if (!url || url.username || url.password || url.search || url.hash ||
      !(local && url.protocol === 'http:' || url.protocol === 'https:' && (!localOnly || local)))
    throw new Error(label + ' needs a ' + (localOnly ? 'loopback HTTP(S)' : 'loopback HTTP or HTTPS') +
      ' URL without credentials, a query or a fragment.');
  return url.href;
}

async function requestJSON(label, url, options, timeout) {
  try {
    const response = await fetch(url, {
      ...options, headers: { Accept: 'application/json', ...options.headers },
      signal: AbortSignal.timeout(timeout), redirect: 'error'
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Invalid(label + ' returned HTTP ' + response.status + '. Check the endpoint and its configuration.');
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body || []) {
      size += chunk.length;
      if (size > 1024 * 1024) throw new Invalid(label + ' response exceeded 1 MiB.');
      chunks.push(chunk);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch (error) {
    if (error instanceof Invalid) throw error;
    if (error.name === 'TimeoutError' || error.name === 'AbortError') throw new Invalid(label + ' timed out.');
    if (error instanceof SyntaxError) throw new Invalid(label + ' did not return valid JSON.');
    throw new Invalid('Could not reach ' + label + '. Check the server and endpoint. Redirects are disabled.');
  }
}

export function providers({ searchUrl, modelUrl, timeout = 15000 } = {}) {
  const search = endpoint(searchUrl, 'ORCHESPRIG_SEARCH_URL', false);
  const model = endpoint(modelUrl, 'ORCHESPRIG_MODEL_URL', true);
  return {
    config: { search, model },
    checkSearch({ enabledFor }) {
      if (!search) throw new Invalid('SearXNG is not configured. Set ORCHESPRIG_SEARCH_URL and restart Node.');
      if (enabledFor !== search) throw new Invalid('Web search is disabled for this endpoint. Enable it in the Web Search node.');
    },
    async search(config, input) {
      this.checkSearch(config);
      const query = input.trim();
      if (!query || query.length > 500) throw new Invalid('SearXNG needs a query of 1–500 characters.');
      const url = new URL(search);
      url.searchParams.set('q', query);
      url.searchParams.set('format', 'json');
      const data = await requestJSON('SearXNG', url, {}, timeout);
      if (!Array.isArray(data?.results)) throw new Invalid('SearXNG did not return a results array. Check JSON support.');
      const results = [];
      for (const item of data.results) {
        if (typeof item?.url !== 'string' || typeof item.title !== 'string' || !item.title.trim()) continue;
        const link = URL.parse(item.url);
        if (!link || !['http:', 'https:'].includes(link.protocol) || link.username || link.password) continue;
        results.push({ title: item.title, url: link.href, snippet: typeof item.content === 'string' ? item.content : '' });
        if (results.length === config.limit) break;
      }
      if (!results.length) throw new Invalid('SearXNG returned no usable results for this query.');
      return results;
    },
    checkModel(config) {
      if (config.provider === 'template') return;
      if (!model) throw new Invalid('Model endpoint is not configured. Set ORCHESPRIG_MODEL_URL and restart Node.');
      if (!config.model.trim()) throw new Invalid('Enter a model ID in the Language Model node.');
    },
    async complete(config, prompt, input) {
      this.checkModel(config);
      const data = await requestJSON('Local model', model, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: config.model.trim(), stream: false, messages: [
          { role: 'system', content: prompt }, { role: 'user', content: input }
        ] })
      }, timeout);
      const text = data?.choices?.[0]?.message?.content;
      if (typeof text !== 'string' || !text.trim()) throw new Invalid('Model returned no chat completion text.');
      return text;
    },
    async localAPI(origin, route, input) {
      const path = route === 'Server time' ? '/api/tools/time' : '/api/tools/statistics';
      return requestJSON('Local API', origin + path, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ input })
      }, timeout);
    }
  };
}
