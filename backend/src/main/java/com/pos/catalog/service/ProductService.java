package com.pos.catalog.service;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.pos.catalog.dto.ProductRequest;
import com.pos.catalog.dto.ProductResponse;
import com.pos.catalog.entity.Category;
import com.pos.catalog.entity.Product;
import com.pos.catalog.exception.CatalogConflictException;
import com.pos.catalog.exception.CatalogEntryNotFoundException;
import com.pos.catalog.exception.CatalogValidationException;
import com.pos.catalog.repository.CategoryRepository;
import com.pos.catalog.repository.ProductRepository;
import com.pos.catalog.repository.ProductSpecifications;

import lombok.RequiredArgsConstructor;

@Service
@RequiredArgsConstructor
public class ProductService {

    private final ProductRepository productRepository;
    private final CategoryRepository categoryRepository;

    @Transactional(readOnly = true)
    public Page<ProductResponse> list(
            String search, UUID categoryId, Boolean active, Boolean lowStock, Pageable pageable) {
        Specification<Product> spec = Specification.allOf(
                ProductSpecifications.notDeleted(),
                ProductSpecifications.matchesSearch(search),
                ProductSpecifications.inCategory(categoryId),
                ProductSpecifications.hasActive(active),
                ProductSpecifications.lowStock(lowStock));
        return productRepository.findAll(spec, pageable).map(ProductResponse::from);
    }

    @Transactional(readOnly = true)
    public ProductResponse get(UUID id) {
        return ProductResponse.from(find(id));
    }

    @Transactional(readOnly = true)
    public ProductResponse getByBarcode(String barcode) {
        return productRepository.findByBarcodeWithCategory(barcode.trim())
                .map(ProductResponse::from)
                .orElseThrow(() -> new CatalogEntryNotFoundException("Product with barcode", barcode));
    }

    @Transactional
    public ProductResponse create(ProductRequest request) {
        String barcode = normalizeBarcode(request.barcode());
        if (barcode != null && productRepository.existsByBarcodeAndDeletedAtIsNull(barcode)) {
            throw new CatalogConflictException("barcode", "Barcode '" + barcode + "' is already in use");
        }

        Product product = Product.builder().build();
        apply(product, request, barcode);
        // stock starts at zero by construction (Product default); only inventory features change it
        return ProductResponse.from(productRepository.save(product));
    }

    @Transactional
    public ProductResponse update(UUID id, ProductRequest request) {
        Product product = find(id);
        String barcode = normalizeBarcode(request.barcode());
        if (barcode != null && productRepository.existsByBarcodeAndIdNotAndDeletedAtIsNull(barcode, id)) {
            throw new CatalogConflictException("barcode", "Barcode '" + barcode + "' is already in use");
        }

        apply(product, request, barcode);
        return ProductResponse.from(product);
    }

    @Transactional
    public ProductResponse setActive(UUID id, boolean active) {
        Product product = find(id);
        product.setActive(active);
        return ProductResponse.from(product);
    }

    /**
     * Removes a product from the catalogue, the till and inventory. Its sales and stock history
     * remain, and its barcode becomes free for another product.
     */
    @Transactional
    public void delete(UUID id) {
        // locked so a sale in progress cannot have its stock update overwritten
        Product product = productRepository.findByIdForUpdate(id)
                .orElseThrow(() -> new CatalogEntryNotFoundException("Product", id));
        product.setActive(false);
        product.setDeletedAt(Instant.now());
    }

    private void apply(Product product, ProductRequest request, String barcode) {
        Category category = categoryRepository.findByIdAndDeletedAtIsNull(request.categoryId())
                .orElseThrow(() -> new CatalogValidationException("categoryId", "Category does not exist"));
        // allow keeping a product in its current category even if that category was deactivated
        boolean changingCategory = product.getCategory() == null
                || !product.getCategory().getId().equals(category.getId());
        if (!category.isActive() && changingCategory) {
            throw new CatalogValidationException("categoryId", "Category is inactive");
        }

        product.setBarcode(barcode);
        product.setName(request.name().trim());
        product.setDescription(blankToNull(request.description()));
        product.setCategory(category);
        product.setUnit(request.unit());
        product.setPrice(request.price());
        product.setCostPrice(request.costPrice());
        product.setLowStockThreshold(request.lowStockThreshold());
    }

    private Product find(UUID id) {
        return productRepository.findByIdWithCategory(id)
                .orElseThrow(() -> new CatalogEntryNotFoundException("Product", id));
    }

    /** A blank barcode means "none"; storing "" would collide on the unique constraint. */
    private static String normalizeBarcode(String barcode) {
        return barcode == null || barcode.isBlank() ? null : barcode.trim();
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }
}
