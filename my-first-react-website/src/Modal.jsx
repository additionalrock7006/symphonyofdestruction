import { useState } from "react";
import { useCart } from "./AddToCartSystem.jsx";
import "./css/Modal.css";

function isMultiSelectGroup(group) {
  return Boolean(
    group?.multiple ||
      group?.allowMultiple ||
      group?.type === "checkbox" ||
      group?.key === "addons"
  );
}

function calculateUnitPrice(basePrice, groups, selections) {
  let unitTotal = Number(basePrice) || 0;

  for (const group of groups) {
    const selectedValue = selections[group.key];
    const options = group.options || [];

    if (isMultiSelectGroup(group)) {
      const chosenLabels = Array.isArray(selectedValue) ? selectedValue : [];
      for (const label of chosenLabels) {
        const matchedOption = options.find((opt) => opt.label === label);
        if (matchedOption) {
          unitTotal += Number(matchedOption.priceDelta ?? matchedOption.priceChange) || 0;
        }
      }
    } else {
      const matchedOption = options.find((opt) => opt.label === selectedValue);
      if (matchedOption) {
        unitTotal += Number(matchedOption.priceDelta ?? matchedOption.priceChange) || 0;
      }
    }
  }

  return unitTotal;
}

function OrderingScreen({ item, onClose }) {
  const { addToCart } = useCart();

  const groups = Array.isArray(item?.optionGroups) ? item.optionGroups : [];

  const [selections, setSelections] = useState(() =>
    Object.fromEntries(
      groups.map((group) => {
        if (isMultiSelectGroup(group)) {
          const initialMulti = Array.isArray(group.defaultValue)
            ? group.defaultValue
            : Array.isArray(group.defaultValues)
            ? group.defaultValues
            : [];
          return [group.key, initialMulti];
        }

        const fallbackLabel = group.options?.[0]?.label ?? "";
        return [group.key, group.defaultValue ?? fallbackLabel];
      })
    )
  );
  const [statusMessage, setStatusMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [notes, setNotes] = useState("");
  const [quantity, setQuantity] = useState(1);

  if (!item) return null;

  const unitPrice = calculateUnitPrice(item.basePrice, groups, selections);
  const totalPrice = unitPrice * quantity;

  function handleSingleSelect(groupKey, value) {
    setSelections((prev) => ({ ...prev, [groupKey]: value }));
  }

  function handleToggleMultiSelect(groupKey, label) {
    setSelections((prev) => {
      const currentList = Array.isArray(prev[groupKey]) ? prev[groupKey] : [];
      const exists = currentList.includes(label);
      const updatedList = exists
        ? currentList.filter((itemLabel) => itemLabel !== label)
        : [...currentList, label];
      return { ...prev, [groupKey]: updatedList };
    });
  }

  function handleAddToCart(e) {
    e.preventDefault();
    setIsSubmitting(true);
    setStatusMessage("");

    addToCart({
      itemId: item.id,
      itemName: item.name,
      category: item.category,
      selections,
      unitPrice,
      quantity,
      totalPrice,
      notes: notes.trim(),
    });

    setIsSubmitting(false);
    setStatusMessage("Added to cart!");
    if (onClose) {
      onClose();
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-item-title"
    >
      <div className="modal-box order-modal">
        <div className="modal-header">
          <div>
            <h2 id="modal-item-title" className="modal-title">{item.name}</h2>
            <p className="modal-price">₱{totalPrice.toFixed(2)}</p>
          </div>
          {onClose && (
            <button
              type="button"
              className="modal-close-btn"
              onClick={onClose}
              aria-label="Close modal"
            >
              ✕
            </button>
          )}
        </div>

        <fieldset className="modal-fieldset quantity">
          <legend className="modal-legend">Quantity</legend>
          <div className="qty-stepper">
            <button
              type="button"
              className="qty-btn"
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              disabled={quantity <= 1}
              aria-label="Decrease quantity"
            >
              −
            </button>

            <input
              type="number"
              min="1"
              className="qty-input"
              value={quantity}
              onChange={(e) => {
                const parsed = parseInt(e.target.value, 10);
                setQuantity(Number.isNaN(parsed) || parsed < 1 ? 1 : parsed);
              }}
            />

            <button
              type="button"
              className="qty-btn"
              onClick={() => setQuantity((q) => q + 1)}
              aria-label="Increase quantity"
            >
              +
            </button>
          </div>
        </fieldset>

        <form className="modal-form" onSubmit={handleAddToCart}>
          {groups.map((group) => {
            const isMulti = isMultiSelectGroup(group);
            const selectedValue = selections[group.key];

            return (
              <fieldset key={group.key} className="modal-fieldset">
                <legend className="modal-legend">{group.label}</legend>
                <div className="option-pills">
                  {(group.options || []).map((option) => {
                    const delta = Number(option.priceDelta ?? option.priceChange) || 0;
                    const isSelected = isMulti
                      ? Array.isArray(selectedValue) && selectedValue.includes(option.label)
                      : selectedValue === option.label;

                    return (
                      <label
                        key={option.label}
                        className={`option-pill ${isSelected ? "is-selected" : ""}`}
                      >
                        <input
                          type={isMulti ? "checkbox" : "radio"}
                          name={isMulti ? `${group.key}-${option.label}` : group.key}
                          value={option.label}
                          checked={isSelected}
                          onChange={() =>
                            isMulti
                              ? handleToggleMultiSelect(group.key, option.label)
                              : handleSingleSelect(group.key, option.label)
                          }
                        />
                        <span>
                          {option.label}
                          {delta > 0 ? ` (+₱${delta})` : ""}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            );
          })}

          <fieldset className="modal-fieldset">
            <legend className="modal-legend">Notes:</legend>
            <input
              type="text"
              className="modal-text-input"
              placeholder="Extra napkins, less ice..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </fieldset>

          <button type="submit" className="modal-submit-btn" disabled={isSubmitting}>
            {isSubmitting ? "Adding..." : `Add to Cart — ₱${totalPrice}`}
          </button>

          {statusMessage && <p className="modal-status">{statusMessage}</p>}
        </form>
      </div>
    </div>
  );
}

export default OrderingScreen;