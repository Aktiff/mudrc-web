/** Webpack loader: import a text file as a default-exported string. */
module.exports = function offlineRawLoader(source) {
  const text = typeof source === "string" ? source : Buffer.from(source).toString("utf8");
  return `export default ${JSON.stringify(text)};`;
};
