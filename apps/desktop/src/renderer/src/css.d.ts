import "react";

// Variáveis usadas por styles.css.
declare module "react" {
  interface CSSProperties {
    "--letters"?: number;
    "--zoom"?: number;
    "--study-width"?: string | null | undefined;
    "--study-height"?: string | null | undefined;
  }
}
