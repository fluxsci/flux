// Shared by the Figure menus. Keep the last tip out of reactivity, then
// snapshot it on open so walking across the palette never moves the menu.
export const menuPointer = { x: -1, y: -1 };
export function menuPoint() {
  return menuPointer.x >= 0 ? { ...menuPointer } : null;
}
