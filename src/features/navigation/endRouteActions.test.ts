import assert from "node:assert/strict";
import test from "node:test";

interface NavigationFlowState {
  showDirections: boolean;
  returningToGate: boolean;
  selectedLocationKey: string | null;
  searchQuery: string;
  activeFilter: string | null;
  isEndRouteDialogOpen: boolean;
  isSearchFocused: boolean;
}

function handleConfirmEndRoute(current: NavigationFlowState): NavigationFlowState {
  return {
    ...current,
    isEndRouteDialogOpen: false,
    selectedLocationKey: null,
    searchQuery: "",
    activeFilter: null,
    showDirections: false,
    returningToGate: false,
  };
}

function handleReplaceDestination(current: NavigationFlowState): NavigationFlowState {
  return {
    ...current,
    isEndRouteDialogOpen: false,
    selectedLocationKey: null,
    searchQuery: "",
    activeFilter: null,
    showDirections: false,
    returningToGate: false,
    isSearchFocused: true,
  };
}

test("end route confirmation action ends active route completely", () => {
  const initial: NavigationFlowState = {
    showDirections: true,
    returningToGate: false,
    selectedLocationKey: "facility:10",
    searchQuery: "CIDG",
    activeFilter: "facility:10",
    isEndRouteDialogOpen: true,
    isSearchFocused: false,
  };

  const next = handleConfirmEndRoute(initial);

  assert.equal(next.isEndRouteDialogOpen, false);
  assert.equal(next.selectedLocationKey, null);
  assert.equal(next.searchQuery, "");
  assert.equal(next.activeFilter, null);
  assert.equal(next.showDirections, false);
  assert.equal(next.returningToGate, false);
  assert.equal(next.isSearchFocused, false);
});

test("replace destination action clears active route and focuses search menu", () => {
  const initial: NavigationFlowState = {
    showDirections: true,
    returningToGate: true,
    selectedLocationKey: "gate:gate_2",
    searchQuery: "Gate 2",
    activeFilter: "gate:gate_2",
    isEndRouteDialogOpen: true,
    isSearchFocused: false,
  };

  const next = handleReplaceDestination(initial);

  assert.equal(next.isEndRouteDialogOpen, false);
  assert.equal(next.selectedLocationKey, null);
  assert.equal(next.searchQuery, "");
  assert.equal(next.activeFilter, null);
  assert.equal(next.showDirections, false);
  assert.equal(next.returningToGate, false);
  assert.equal(next.isSearchFocused, true, "Search input should be focused to prompt user for new destination");
});
