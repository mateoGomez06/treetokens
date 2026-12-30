export interface AccountMailer {
  sendPasswordLink(message: { readonly to: string; readonly url: string }): Promise<void>;
}
