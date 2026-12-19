import {
  ATTACH_VARIANTS,
  BRAND_REPOSITORY,
  CATEGORY_REPOSITORY,
  CREATE_MANUAL_VARIANT,
  createProvider,
  DELETE_MANUAL_VARIANT,
  EDIT_VARIANT,
  LIST_UNASSIGNED_VARIANTS,
  LIST_VARIANTS,
  MERGE_PRODUCTS,
  MOVE_VARIANTS,
  PRODUCT_REPOSITORY,
  RELEASE_VARIANT_OVERRIDE,
  RELEASE_VARIANT_STOCK,
  RESERVE_VARIANT_STOCK,
  SPLIT_PRODUCT,
  STOCK_REPOSITORY,
  VARIANT_REPOSITORY,
} from '@common/di'
import {
  AttachVariantsUseCase,
  CreateManualVariantUseCase,
  DeleteManualVariantUseCase,
  EditVariantUseCase,
  ListUnassignedVariantsUseCase,
  ListVariantsUseCase,
  MergeProductsUseCase,
  MoveVariantsUseCase,
  ReleaseVariantOverrideUseCase,
  ReleaseVariantStockUseCase,
  ReserveVariantStockUseCase,
  SplitProductUseCase,
} from '@api/product/application'

export const ProductVariantAdminUseCaseProviders = [
  createProvider<ListUnassignedVariantsUseCase>(
    LIST_UNASSIGNED_VARIANTS,
    ListUnassignedVariantsUseCase,
    [VARIANT_REPOSITORY],
  ),
  createProvider<AttachVariantsUseCase>(ATTACH_VARIANTS, AttachVariantsUseCase, [
    PRODUCT_REPOSITORY,
    VARIANT_REPOSITORY,
  ]),
  createProvider<MoveVariantsUseCase>(MOVE_VARIANTS, MoveVariantsUseCase, [
    PRODUCT_REPOSITORY,
    VARIANT_REPOSITORY,
  ]),
  createProvider<MergeProductsUseCase>(MERGE_PRODUCTS, MergeProductsUseCase, [
    PRODUCT_REPOSITORY,
    VARIANT_REPOSITORY,
  ]),
  createProvider<SplitProductUseCase>(SPLIT_PRODUCT, SplitProductUseCase, [
    PRODUCT_REPOSITORY,
    VARIANT_REPOSITORY,
    CATEGORY_REPOSITORY,
    BRAND_REPOSITORY,
  ]),
  createProvider<CreateManualVariantUseCase>(CREATE_MANUAL_VARIANT, CreateManualVariantUseCase, [
    PRODUCT_REPOSITORY,
    VARIANT_REPOSITORY,
  ]),
  createProvider<EditVariantUseCase>(EDIT_VARIANT, EditVariantUseCase, [
    PRODUCT_REPOSITORY,
    VARIANT_REPOSITORY,
  ]),
  createProvider<ReleaseVariantOverrideUseCase>(
    RELEASE_VARIANT_OVERRIDE,
    ReleaseVariantOverrideUseCase,
    [VARIANT_REPOSITORY],
  ),
  createProvider<DeleteManualVariantUseCase>(DELETE_MANUAL_VARIANT, DeleteManualVariantUseCase, [
    VARIANT_REPOSITORY,
  ]),
  createProvider<ListVariantsUseCase>(LIST_VARIANTS, ListVariantsUseCase, [VARIANT_REPOSITORY]),
  createProvider<ReserveVariantStockUseCase>(RESERVE_VARIANT_STOCK, ReserveVariantStockUseCase, [
    STOCK_REPOSITORY,
  ]),
  createProvider<ReleaseVariantStockUseCase>(RELEASE_VARIANT_STOCK, ReleaseVariantStockUseCase, [
    STOCK_REPOSITORY,
  ]),
]
