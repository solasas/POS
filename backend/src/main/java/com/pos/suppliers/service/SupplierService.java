package com.pos.suppliers.service;

import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.pos.purchasing.exception.PurchasingException;
import com.pos.suppliers.dto.SupplierRequest;
import com.pos.suppliers.dto.SupplierResponse;
import com.pos.suppliers.entity.Supplier;
import com.pos.suppliers.repository.SupplierRepository;

import lombok.RequiredArgsConstructor;

@Service
@RequiredArgsConstructor
public class SupplierService {

    private static final Logger log = LoggerFactory.getLogger(SupplierService.class);

    private final SupplierRepository supplierRepository;

    @Transactional(readOnly = true)
    public Page<SupplierResponse> list(String search, Boolean active, Pageable pageable) {
        Specification<Supplier> spec = (root, query, cb) -> cb.conjunction();
        if (search != null && !search.isBlank()) {
            String pattern = "%" + search.trim().toLowerCase()
                    .replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
            spec = spec.and((root, query, cb) -> cb.or(
                    cb.like(cb.lower(root.get("name")), pattern, '\\'),
                    cb.like(cb.lower(root.get("code")), pattern, '\\'),
                    cb.like(cb.lower(root.get("contactPerson")), pattern, '\\'),
                    cb.like(cb.lower(root.get("email")), pattern, '\\'),
                    cb.like(root.get("phone"), pattern, '\\')));
        }
        if (active != null) {
            spec = spec.and((root, query, cb) -> cb.equal(root.get("active"), active));
        }
        return supplierRepository.findAll(spec, pageable).map(SupplierResponse::from);
    }

    @Transactional(readOnly = true)
    public SupplierResponse get(UUID id) {
        return SupplierResponse.from(find(id));
    }

    @Transactional
    public SupplierResponse create(SupplierRequest request) {
        String code = normalizeCode(request.code());
        if (supplierRepository.existsByCode(code)) {
            throw PurchasingException.supplierCodeTaken(code);
        }
        Supplier supplier = Supplier.builder().build();
        apply(supplier, request, code);
        Supplier saved = supplierRepository.saveAndFlush(supplier);
        log.info("supplier.created id={} code={}", saved.getId(), saved.getCode());
        return SupplierResponse.from(saved);
    }

    @Transactional
    public SupplierResponse update(UUID id, SupplierRequest request) {
        Supplier supplier = find(id);
        String code = normalizeCode(request.code());
        if (supplierRepository.existsByCodeAndIdNot(code, id)) {
            throw PurchasingException.supplierCodeTaken(code);
        }
        apply(supplier, request, code);
        return SupplierResponse.from(supplierRepository.saveAndFlush(supplier));
    }

    @Transactional
    public SupplierResponse setActive(UUID id, boolean active) {
        Supplier supplier = find(id);
        supplier.setActive(active);
        log.info("supplier.status id={} active={}", id, active);
        return SupplierResponse.from(supplierRepository.saveAndFlush(supplier));
    }

    /** Loads a supplier that may receive new purchase orders; inactive ones are refused. */
    @Transactional(readOnly = true)
    public Supplier requireActive(UUID id) {
        Supplier supplier = find(id);
        if (!supplier.isActive()) {
            throw PurchasingException.supplierInactive(supplier.getName());
        }
        return supplier;
    }

    private Supplier find(UUID id) {
        return supplierRepository.findById(id).orElseThrow(() -> PurchasingException.supplierNotFound(id));
    }

    private static void apply(Supplier supplier, SupplierRequest request, String code) {
        supplier.setCode(code);
        supplier.setName(request.name().trim());
        supplier.setContactPerson(request.contactPerson().trim());
        supplier.setPhone(request.phone().trim());
        supplier.setEmail(request.email().trim().toLowerCase());
        supplier.setAddress(request.address().trim());
        supplier.setTaxNumber(blankToNull(request.taxNumber()));
        supplier.setNotes(blankToNull(request.notes()));
    }

    /** Codes are case-insensitive identifiers, stored upper-case. */
    private static String normalizeCode(String code) {
        return code.trim().toUpperCase();
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }
}
