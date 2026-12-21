const test = require('node:test');
const assert = require('node:assert/strict');
const { imageDimension, MAX_IMAGE_DIMENSION } = require('../shared/image-dimensions');

test('imageDimension accepts positive integer pixel dimensions', () => {
  assert.equal(imageDimension('1'), 1);
  assert.equal(imageDimension('1920'), 1920);
  assert.equal(imageDimension(String(MAX_IMAGE_DIMENSION)), MAX_IMAGE_DIMENSION);
});

test('imageDimension ignores invalid or implausible metadata', () => {
  for (const value of ['', '0', '-1', '1.5', 'NaN', 'Infinity', '12001', '999999999999999999999']) {
    assert.equal(imageDimension(value), null, String(value));
  }
});
