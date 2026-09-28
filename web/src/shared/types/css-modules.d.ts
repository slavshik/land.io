declare module "*.module.css" {
    const classes: { readonly [key: string]: string };
    export default classes;
}

/** Global stylesheets imported for their side effect (fonts, design tokens). */
declare module "*.css";
