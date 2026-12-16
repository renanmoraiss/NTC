export type UploadInput = { title: string; alt: string; bytes: Buffer };
export type UploadResult = { status: number; body: unknown };
export type UploadAuthority = {
  check(token: string): Promise<boolean>;
  store(token: string, input: UploadInput): Promise<false | UploadResult>;
};
type RawUploadAuthority = {
  check(token: string): Promise<unknown>;
  store(token: string, input: UploadInput): Promise<unknown>;
};

// A autoridade real continua responsável pelo MFA e pelo lock de escrita.
// Booleano positivo só é válido na pré-verificação, nunca como recibo.
export function createNativeUploadAuthority(authority: RawUploadAuthority): UploadAuthority {
  return {
    async check(token) {
      return (await authority.check(token)) === true;
    },
    async store(token, input) {
      const result = await authority.store(token, input);
      if (result === false || result === null || result === undefined) return false;
      if (typeof result !== 'object' || Array.isArray(result) ||
          !('status' in result) || !('body' in result) ||
          (result.status !== 200 && result.status !== 201 && result.status !== 400 && result.status !== 409) ||
          result.body === null || typeof result.body !== 'object' || Array.isArray(result.body)) {
        throw new Error('Resultado de mídia incompatível.');
      }
      return { status: result.status, body: result.body };
    },
  };
}
