import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ItemVisual } from './ItemVisual.tsx';

const item = {
  title: 'Blue backpack',
  category: 'Bags',
  colors: ['Blue'],
  imageUrls: ['https://example.invalid/backpack.jpg'],
  sensitiveFlag: true,
};

const flagged = renderToStaticMarkup(createElement(ItemVisual, { item }));
assert.match(flagged, /Privacy Guard Active/);
assert.doesNotMatch(flagged, /<img\b|backpack\.jpg/);

const unflagged = renderToStaticMarkup(createElement(ItemVisual, {
  item: { ...item, sensitiveFlag: false },
}));
assert.match(unflagged, /<img\b/);
assert.match(unflagged, /backpack\.jpg/);

console.log('Item visual privacy checks passed.');
