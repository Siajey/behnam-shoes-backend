import {
    CreateProductInput,
    Product,
} from '../entities'
import {
    NewShoeDetails,
    ShoeProduct
} from '../child-entities'

export type NewProductData = CreateProductInput & {
    type: 'shoe'
} & NewShoeDetails

export function createProduct(data: NewProductData): Product {
    switch (data.type) {
        case 'shoe':
            return ShoeProduct.create(data)
    }
}