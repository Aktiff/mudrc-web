/** Webpack loader: import a woff2 file as a data URL string. */
module.exports = function offlineFontLoader(source) {
  const buf = Buffer.isBuffer(source) ? source : Buffer.from(source);
  return `export default ${JSON.stringify(`data:font/woff2;base64,${buf.toString("base64")}`)};`;
};
module.exports.raw = true;
