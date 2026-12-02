/**
 * Abre la carta vinculada a una notificación y persiste su propio recibo de
 * lectura. Ambas operaciones se ejecutan en paralelo, pero Promise.all observa
 * los dos resultados para no dejar rechazos de red sin gestionar.
 */
export async function openNotificationAndMarkRead(controller, notificationId, letterId) {
  const readPromise = controller.markNotificationRead(notificationId);
  const openPromise = letterId ? controller.openLetter(letterId) : Promise.resolve();
  await Promise.all([openPromise, readPromise]);
}
