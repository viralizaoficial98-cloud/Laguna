export class ActionError extends Error {
  constructor(
    message: string,
    public status = 400,
    /** dados adicionais seguros devolvidos ao cliente (ex.: lançamentos a reutilizar) */
    public extra?: Record<string, unknown>,
  ) {
    super(message);
  }
}
