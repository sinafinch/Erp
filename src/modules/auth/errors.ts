/** An error with a message that is safe to show to the user (in Persian). */
export class AppError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AppError";
  }
}
