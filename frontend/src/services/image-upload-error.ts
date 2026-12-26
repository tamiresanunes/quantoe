/**
 * O registro foi salvo, mas a imagem não foi enviada. `saved` traz o que foi
 * salvo, para a tela seguir em frente e só avisar sobre a imagem.
 */
export class ImageUploadError<T = unknown> extends Error {
  constructor(
    readonly saved: T,
    message: string,
  ) {
    super(message);
    this.name = 'ImageUploadError';
  }
}
