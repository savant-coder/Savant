const MAX_IMAGE_DIMENSION = 12000;

/** Accept only plausible positive integer pixel dimensions from upload metadata. */
function imageDimension(value) {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 && n <= MAX_IMAGE_DIMENSION ? n : null;
}

module.exports = { imageDimension, MAX_IMAGE_DIMENSION };
