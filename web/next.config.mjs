/** Static export: the V-Pie server serves these files itself (one process, one port),
 *  which is what the .deb package runs. In dev, `next dev` talks to the API on :4000. */
export default { output: "export", images: { unoptimized: true }, trailingSlash: true };
