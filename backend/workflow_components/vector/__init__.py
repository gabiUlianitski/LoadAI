"""
Vector Components
VectorVault cross-model migration & domain training:
  - Migration: Vector Source -> VectorVault Projector -> Vector Target
  - Training:  File Connector -> VectorVault Trainer -> Embedding Model Target
"""
from .vector_source import VectorSourceComponent
from .vector_projector import VectorVaultProjectorComponent
from .vector_target import VectorTargetComponent
from .vector_trainer import VectorVaultTrainerComponent
from .model_target import EmbeddingModelTargetComponent

__all__ = [
    "VectorSourceComponent",
    "VectorVaultProjectorComponent",
    "VectorTargetComponent",
    "VectorVaultTrainerComponent",
    "EmbeddingModelTargetComponent",
]
