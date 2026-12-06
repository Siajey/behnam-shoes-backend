import {CreateProductInput, Product, ProductProps} from '../entities'
import {cleanShoeDetails} from "../services"
import {AttributeRule} from "../value-objects"

export const SHOE_GENDERS = ['men', 'women', 'unisex', 'kids'] as const
export type ShoeGender = (typeof SHOE_GENDERS)[number]

export interface ShoeDetails {
    gender: ShoeGender
    upperMaterial: string | null
    soleMaterial: string | null
    usage: string | null
    countryOfOrigin: string | null
    closureType: string | null
    weightGrams: number | null
}

export type NewShoeDetails = { gender: ShoeGender } & Partial<Omit<ShoeDetails, 'gender'>>

const isValidShoeSize = (value: string): boolean => {
    const n = Number(value)
    return Number.isFinite(n) && n >= 16 && n <= 50 && Number.isInteger(n * 2)
}

export class ShoeProduct extends Product {
    readonly type = 'shoe' as const
    readonly attributeRules: readonly AttributeRule[] = [
        {name: 'size', required: true, validate: isValidShoeSize},
        {name: 'color', required: true},
    ]

    private constructor(props: ProductProps, private details: ShoeDetails) {
        super(props)
    }

    static create(input: CreateProductInput & NewShoeDetails): ShoeProduct {
        const details: ShoeDetails = {
            gender: input.gender,
            upperMaterial: null,
            soleMaterial: null,
            usage: null,
            countryOfOrigin: null,
            closureType: null,
            weightGrams: null,
            ...cleanShoeDetails(input),
        }
        return new ShoeProduct(Product.buildProps(input), details)
    }

    static restore(props: ProductProps, details: ShoeDetails): ShoeProduct {
        return new ShoeProduct(props, details)
    }

    get gender() {
        return this.details.gender
    }

    get upperMaterial() {
        return this.details.upperMaterial
    }

    get soleMaterial() {
        return this.details.soleMaterial
    }

    get usage() {
        return this.details.usage
    }

    get countryOfOrigin() {
        return this.details.countryOfOrigin
    }

    get closureType() {
        return this.details.closureType
    }

    get weightGrams() {
        return this.details.weightGrams
    }


    updateShoeDetails(input: Partial<ShoeDetails>): void {
        const {gender, ...extras} = input
        this.details = {
            ...this.details,
            ...(gender !== undefined ? {gender} : {}),
            ...cleanShoeDetails(extras),
        }
        this.props.updatedAt = new Date()
    }
}