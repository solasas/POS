package com.pos.purchasing.service;

import java.math.BigDecimal;
import java.math.RoundingMode;

/**
 * Purchase-order money maths (BigDecimal, scale 2, HALF_UP, line by line):
 * gross = qty x unit cost; taxable = gross - discount; tax = taxable x rate; line total = taxable + tax.
 * Order totals are sums of the rounded line figures.
 */
final class PurchaseOrderPricing {

    private static final BigDecimal HUNDRED = BigDecimal.valueOf(100);

    record Line(BigDecimal gross, BigDecimal discount, BigDecimal tax, BigDecimal total) {
    }

    private PurchaseOrderPricing() {
    }

    /** @return the priced line, or {@code null} when the discount exceeds the gross amount */
    static Line price(BigDecimal quantity, BigDecimal unitCost, BigDecimal discount, BigDecimal taxRatePercent) {
        BigDecimal gross = quantity.multiply(unitCost).setScale(2, RoundingMode.HALF_UP);
        BigDecimal disc = discount == null ? BigDecimal.ZERO.setScale(2) : discount.setScale(2, RoundingMode.HALF_UP);
        if (disc.compareTo(gross) > 0) {
            return null;
        }
        BigDecimal taxable = gross.subtract(disc);
        BigDecimal rate = taxRatePercent == null ? BigDecimal.ZERO : taxRatePercent;
        BigDecimal tax = taxable.multiply(rate).divide(HUNDRED, 2, RoundingMode.HALF_UP);
        return new Line(gross, disc, tax, taxable.add(tax));
    }
}
