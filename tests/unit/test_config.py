"""Unit tests for typed YAML configuration loading and validation."""

from __future__ import annotations

import shutil
from pathlib import Path

import pytest
import yaml

from sim_core.config import ConfigurationError, load_app_config, resolve_default_config_dir


def test_load_default_app_config_succeeds() -> None:
    """Default repository YAML configs load cleanly with expected Phase 0 invariants."""
    config = load_app_config()

    assert config.simulation.timing.autonomy_budget_s == pytest.approx(60.0)
    assert config.simulation.timing.physics_dt_s > 0.0
    assert len(config.sensors.aruco.marker_ids) == 4
    assert config.world.landing_pad.size_m > 0.0
    assert config.mission.name == "phase0_teleop"
    assert config.mission.phase == 0
    assert len(config.config_hash) == 64


def test_config_hash_is_deterministic() -> None:
    """Loading identical configuration twice produces the exact same SHA-256 digest."""
    first = load_app_config()
    second = load_app_config()

    assert first.config_hash == second.config_hash


def test_missing_config_file_raises_configuration_error(tmp_path: Path) -> None:
    """Missing YAML files raise a descriptive ConfigurationError."""
    with pytest.raises(ConfigurationError, match="not found"):
        load_app_config(config_dir=tmp_path)


def test_invalid_geofence_bounds_raise_configuration_error(tmp_path: Path) -> None:
    """Inverted geofence min/max bounds are rejected during validation."""
    default_dir = resolve_default_config_dir()
    shutil.copytree(default_dir, tmp_path / "configs")
    sim_yaml = tmp_path / "configs" / "constants" / "simulation.yaml"

    data = yaml.safe_load(sim_yaml.read_text(encoding="utf-8"))
    data["geofence"]["min_x_m"] = 10.0
    data["geofence"]["max_x_m"] = -10.0
    sim_yaml.write_text(yaml.safe_dump(data), encoding="utf-8")

    with pytest.raises(ConfigurationError, match="min_x_m"):
        load_app_config(config_dir=tmp_path / "configs")


def test_duplicate_aruco_marker_ids_raise_configuration_error(tmp_path: Path) -> None:
    """Duplicate ArUco marker IDs are rejected because pad corners require 4 distinct IDs."""
    default_dir = resolve_default_config_dir()
    shutil.copytree(default_dir, tmp_path / "configs")
    sensors_yaml = tmp_path / "configs" / "constants" / "sensors.yaml"

    data = yaml.safe_load(sensors_yaml.read_text(encoding="utf-8"))
    data["aruco"]["marker_ids"] = [0, 1, 1, 3]
    sensors_yaml.write_text(yaml.safe_dump(data), encoding="utf-8")

    with pytest.raises(ConfigurationError, match="unique"):
        load_app_config(config_dir=tmp_path / "configs")


def test_missing_required_field_raises_configuration_error(tmp_path: Path) -> None:
    """Deleting a required constant prevents silent fallback to magic numbers."""
    default_dir = resolve_default_config_dir()
    shutil.copytree(default_dir, tmp_path / "configs")
    sim_yaml = tmp_path / "configs" / "constants" / "simulation.yaml"

    data = yaml.safe_load(sim_yaml.read_text(encoding="utf-8"))
    del data["timing"]["autonomy_budget_s"]
    sim_yaml.write_text(yaml.safe_dump(data), encoding="utf-8")

    with pytest.raises(ConfigurationError, match="autonomy_budget_s"):
        load_app_config(config_dir=tmp_path / "configs")


def test_trees_closer_than_one_full_tree_diameter_raise_configuration_error(
    tmp_path: Path,
) -> None:
    """Trees violating the 1-full-tree-diameter clear gap rule are rejected."""
    default_dir = resolve_default_config_dir()
    shutil.copytree(default_dir, tmp_path / "configs")
    orchard_yaml = tmp_path / "configs" / "constants" / "orchard.yaml"

    data = yaml.safe_load(orchard_yaml.read_text(encoding="utf-8"))
    data["phase0_trees"][1]["x_m"] = data["phase0_trees"][0]["x_m"] + 2.0
    data["phase0_trees"][1]["y_m"] = data["phase0_trees"][0]["y_m"]
    orchard_yaml.write_text(yaml.safe_dump(data), encoding="utf-8")

    with pytest.raises(ConfigurationError, match="too close"):
        load_app_config(config_dir=tmp_path / "configs")
