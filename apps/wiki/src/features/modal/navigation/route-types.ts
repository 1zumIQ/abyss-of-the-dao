export type ScopedModalRouteTarget = {
  href: import('next').Route;
  displayPath?: import('next').Route;
};

export type ModalRouteResolver = (path: string) => ScopedModalRouteTarget;

export type ModalSurfaceRouteAdapter = {
  resolveRoute: ModalRouteResolver;
  onClose?: () => void;
};
