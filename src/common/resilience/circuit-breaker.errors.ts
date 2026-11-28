export class CircuitBreakerError extends Error {
    constructor(
        readonly circuit: string,
        message: string,
    ) {
        super(message)
        this.name = new.target.name
    }
}

export class CircuitOpenError extends CircuitBreakerError {
    constructor(circuit: string) {
        super(circuit, `Circuit "${circuit}" is open`)
    }
}

export class CircuitTimeoutError extends CircuitBreakerError {
    constructor(circuit: string) {
        super(circuit, `Circuit "${circuit}" timed out`)
    }
}