// Component-scoped styles; the consuming App's bundler supplies the class map.
declare module '*.module.css' {
  const classes: Readonly<Record<string, string>>;
  export default classes;
}
