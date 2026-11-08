export default [
  { id: "bar-wrong-keys", tool: "render_diagram", args: { kind: "bar", spec: { data: [{ x: "a", y: 1 }], horizontal: true } } },
  { id: "pie-wrong-keys", tool: "render_diagram", args: { kind: "pie", spec: { slices: { a: 1 } } } },
];
