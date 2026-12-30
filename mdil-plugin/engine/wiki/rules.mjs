export const LAYER_RULE = "The most specific layer wins: a project's own code over its client's layer, the client's layer over the product's, the product's over core.";
export const VERSION_RULE = "The library version is found the same way: a project's own pin (from its code), then its client's pin, then its product's pin, then the core default. Every answer names the layer that decided it.";
export const ISOLATION_TEXT = {
  walled: "walled off: a client's project reads core, its product, its own client and itself. Other clients' overrides, recipes, projects and patterns are not part of what it reads.",
  'shared-read': "shared read: a client's project may also read patterns seen in other clients' projects. Other clients' overrides (tokens, recipes, content rules) are still not part of what it reads.",
};
