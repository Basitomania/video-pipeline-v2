// The Caspian lies about 28 m below the oceans, and the elevation tiles give its surface in one place and its floor in the
// next: read as they are, the sea is a patchwork of blocks and its low shore is under water. So here the sea is one even
// depth, and the shore below 0 m is low land. Every other height is left as it is.
const WEST = 46.5, EAST = 55, SOUTH = 36.3, NORTH = 47.3, SURFACE = -27.5, DEPTH = -100, SHORE = 6;
export const caspian = (metres: number, lon: number, lat: number) =>
  lon < WEST || lon > EAST || lat < SOUTH || lat > NORTH || metres >= SHORE ? metres : metres < SURFACE ? DEPTH : SHORE;
