// Stylesheets are bundled by the consuming App: component-scoped modules
// supply a class map and plain sheets load for their side effects.
declare module '*.module.css' {
  const classes: Readonly<Record<string, string>>;
  export default classes;
}
declare module '*.css' {}
