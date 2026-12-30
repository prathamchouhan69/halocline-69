import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { WEB_AND_DOCS } from './webAndDocs';

function mountExport() {
  const elements = new Map();
  function element(id?: string) {
    if (id && elements.has(id)) return elements.get(id);
    const node = {
      innerHTML: '', textContent: '', value: '', readOnly: false, disabled: false,
      classList: { add() {}, remove() {} }, dataset: {}, appendChild() {}, focus() {},
    };
    if (id) elements.set(id, node);
    return node;
  }
  const requests: { method: string; args: unknown[]; success: (value: unknown) => void; failure: () => void }[] = [];
  function withSuccessHandler(success: (value: unknown) => void) {
    return {
      withFailureHandler(failure: () => void) {
        return Object.fromEntries(['apiGetBootstrap', 'apiParsePrompt', 'apiPreviewDraft', 'apiPostDraft'].map(method => [
          method, (...args: unknown[]) => requests.push({ method, args, success, failure }),
        ]));
      },
    };
  }
  const context = {
    document: { getElementById: element, createElement: () => element() },
    google: { script: { run: { withSuccessHandler } } },
    navigator: { onLine: true }, window: {}, setTimeout: () => 1, clearTimeout() {},
  };
  const exported = WEB_AND_DOCS.find(file => file.filename === 'AppScript.html');
  if (!exported) throw new Error('The Apps Script client export is missing.');
  const script = exported.code.replace(/<\/?script>/g, '');
  runInNewContext(script, context);
  return { element, requests, run: (source: string) => runInNewContext(source, context) };
}

test('exported Apps Script UI suppresses duplicate posts and waits for confirmation', () => {
  const { element, requests, run } = mountExport();
  assert.equal(requests.shift()?.method, 'apiGetBootstrap');
  element('promptBox').value = 'R 2500 client cash';
  run('parseEntry()');
  requests.shift()?.success({ status: 'complete', draft: { mode: 'R', draftId: 'test-draft' } });
  requests.shift()?.success({ valid: true, lines: [], netChange: 0 });
  assert.match(element('previewCard').innerHTML, /No balance effect/);
  run('confirmPost(); confirmPost();');
  assert.equal(requests.length, 1);
  const post = requests.shift();
  if (!post) throw new Error('No post request was captured.');
  assert.equal(post.method, 'apiPostDraft');
  assert.equal((post.args[0] as { draftId: string }).draftId, 'test-draft');
  assert.equal(element('postButton').textContent, 'Posting…');
  post.success({ ok: true, voucherId: 'V-TEST' });
  assert.equal(requests.shift()?.method, 'apiGetBootstrap');
  assert.match(element('entryMsg').textContent, /Posted V-TEST/);
});

test('an uncertain Apps Script response does not unlock posting for a retry', () => {
  const { element, requests, run } = mountExport();
  requests.shift();
  run('CURRENT_DRAFT = { mode: "H", draftId: "test-held" }; NET_ACK = true; confirmPost();');
  requests.shift()?.failure();
  assert.equal(requests.shift()?.method, 'apiGetBootstrap');
  assert.match(element('entryMsg').textContent, /Status unknown: check recent vouchers/);
  assert.equal(element('postButton').disabled, true);
  run('confirmPost()');
  assert.equal(requests.length, 0);
});
