export const MAP_BUILDER_NAVIGATION_REQUEST_EVENT = "campnavi:map-builder-navigation-request";
export const MAP_BUILDER_OPEN_VERSIONS_EVENT = "campnavi:map-builder-open-versions";

export interface MapBuilderNavigationRequestDetail {
  continueNavigation: () => void;
}
