import {ConflictError, NotFoundError, ValidationError} from "@common/errors";

export class VariantNotFoundError extends NotFoundError {
    constructor(details?: unknown) {
        super({ message: 'errors.variant.notFound', code: 'VARIANT_NOT_FOUND', details })
    }
}
export class InvalidVariantPriceError extends ValidationError {
    constructor() {
        super({ message: 'errors.variant.invalidPrice', code: 'VARIANT_INVALID_PRICE' })
    }
}
export class InvalidVariantStockError extends ValidationError {
    constructor() {
        super({ message: 'errors.variant.invalidStock', code: 'VARIANT_INVALID_STOCK' })
    }
}

export class VariantAttributesInvalidError extends ValidationError {
    constructor(problems: { missing: string[]; invalid: string[]; variantId: string }[]) {
        super({
            message: 'errors.variant.invalidAttributes',
            code: 'VARIANT_INVALID_ATTRIBUTES',
            details: { problems },
        })
    }
}

export class VariantAlreadyAssignedError extends ConflictError {
    constructor(variantIds: string[]) {
        super({
            message: 'errors.variant.alreadyAssigned',
            code: 'VARIANT_ALREADY_ASSIGNED',
            details: { variantIds },
        })
    }
}

export class InvalidVariantFieldError extends ValidationError {
    constructor(field: string) {
        super({ message: 'errors.variant.invalidField', code: 'VARIANT_INVALID_FIELD', details: { field } })
    }
}

export class VariantSkuAlreadyExistsError extends ConflictError {
    constructor(sku: string) {
        super({ message: 'errors.variant.skuAlreadyExists', code: 'VARIANT_SKU_ALREADY_EXISTS', details: { sku } })
    }
}

export class VariantNotDeletableError extends ConflictError {
    constructor() {
        super({ message: 'errors.variant.notDeletable', code: 'VARIANT_NOT_DELETABLE' })
    }
}

export class VariantNotOverriddenError extends ConflictError {
    constructor() {
        super({ message: 'errors.variant.notOverridden', code: 'VARIANT_NOT_OVERRIDDEN' })
    }
}

export class InsufficientStockError extends ConflictError {
    constructor(variantIds: string[]) {
        super({
            message: 'errors.variant.insufficientStock',
            code: 'VARIANT_INSUFFICIENT_STOCK',
            details: { variantIds },
        })
    }
}

export class InvalidShoeDetailsError extends ValidationError {
    constructor(field: string) {
        super({
            message: 'errors.product.invalidShoeDetails',
            code: 'PRODUCT_INVALID_SHOE_DETAILS',
            details: { field },
        })
    }
}