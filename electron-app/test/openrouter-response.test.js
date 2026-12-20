const assert = require('node:assert/strict');
const test = require('node:test');
const { extractOpenRouterText } = require('../openrouter-response');

test('extracts plain OpenRouter text content', () => {
  assert.equal(extractOpenRouterText('  Answer  '), 'Answer');
});

test('joins text from content-block arrays', () => {
  assert.equal(
    extractOpenRouterText([
      { type: 'text', text: 'First point' },
      { type: 'text', text: 'Second point' },
    ]),
    'First point\nSecond point',
  );
});

test('extracts text nested in an object content shape', () => {
  assert.equal(
    extractOpenRouterText({ type: 'message', parts: [{ text: 'Structured answer' }] }),
    'Structured answer',
  );
});

test('ignores non-text content', () => {
  assert.equal(extractOpenRouterText({ type: 'image', image_url: 'data:image/png;base64,...' }), '');
});
