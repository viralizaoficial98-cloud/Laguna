import Image, { type ImageProps } from "next/image";

/**
 * next/image para o site público. As imagens carregadas no painel (/api/site/images/…) são servidas
 * directamente (sem o optimizador), para que as imagens de rascunho respeitem a sessão de pré-visualização.
 */
export function SiteImage(props: ImageProps) {
  const src = typeof props.src === "string" ? props.src : "";
  const { alt, ...rest } = props;
  return <Image alt={alt} {...rest} unoptimized={props.unoptimized ?? src.startsWith("/api/")} />;
}
