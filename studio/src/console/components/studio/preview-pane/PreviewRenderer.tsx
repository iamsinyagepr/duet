import { useState, useEffect } from "react";
import { MdArrowForward, MdMenu, MdShoppingBag, MdClose, MdCheck } from "react-icons/md";
import { productsForFixture, type PreviewProduct, formatMoney, previewStore } from "../../../../lib/studio/fixtures";
import type { StudioExample, PreviewSettings } from "../../../../lib/studio/types";
import { Button } from "../../../../components/ui";
import { StudioDialog } from "../../../../components/studio/StudioChrome";
import { FoodArt } from "./FoodArt";
import { MdCodeIcon } from "./MdCodeIcon";

export function PreviewRenderer({
  example,
  settings,
  interactive = true,
}: {
  example: StudioExample;
  settings: PreviewSettings;
  interactive?: boolean;
}) {
  const products = productsForFixture(settings.fixture);
  const [selected, setSelected] = useState<string[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [page, setPage] = useState("Menu");
  const [pendingProduct, setPendingProduct] = useState<PreviewProduct>();
  const [portion, setPortion] = useState("regular");
  useEffect(() => {
    setSelected([]);
    setMenuOpen(false);
    setPage("Menu");
    setPendingProduct(undefined);
  }, [example.id, settings.fixture]);
  const select = (product: PreviewProduct) => {
    if (!interactive || !product.is_available) return;
    if (product.needs_selection) {
      setPendingProduct(product);
      setPortion("regular");
      return;
    }
    setSelected((ids) => [...ids, product.id]);
  };
  const card = (product: PreviewProduct, index: number) => (
    <article
      key={`${product.id}-${index}`}
      className={`fixture-product ${settings.variant === "horizontal" || settings.variant === "list" || settings.variant === "compact" ? "fixture-product-horizontal" : ""}`}
    >
      {product.image && <FoodArt name={product.name} />}
      <div className="fixture-product-body">
        <div className="fixture-product-tags">
          {product.compare_at_price_cents && <span>Special</span>}
          {!product.is_available && <span>Unavailable</span>}
        </div>
        <h3>{product.name}</h3>
        {settings.showDescription && product.description && (
          <p>{product.description}</p>
        )}
        <div className="fixture-product-price">
          <strong>{formatMoney(product.display_price_cents)}</strong>
          {product.compare_at_price_cents && (
            <del>{formatMoney(product.compare_at_price_cents)}</del>
          )}
        </div>
        <button
          type="button"
          disabled={!product.is_available || !interactive}
          tabIndex={interactive ? 0 : -1}
          onClick={() => select(product)}
        >
          {!product.is_available
            ? "Back soon"
            : product.needs_selection
              ? "Choose options"
              : "Add to basket"}
          <MdArrowForward />
        </button>
      </div>
    </article>
  );
  const isTemplate = example.type === "template";
  const nav = (
    <>
      <header className="fixture-navigation">
        {settings.variant !== "topbar" && (
          <button
            type="button"
            aria-label="Open example menu"
            className="fixture-menu-button"
            onClick={() => setMenuOpen(true)}
            disabled={!interactive}
          >
            <MdMenu />
          </button>
        )}
        <strong>
          {previewStore.name}
          <span>.</span>
        </strong>
        {settings.variant === "topbar" && (
          <nav className="fixture-nav-links" aria-label="Example navigation">
            {["Home", "Menu", "About"].map((label) => (
              <button
                key={label}
                type="button"
                aria-pressed={page === label}
                disabled={!interactive}
                onClick={() => setPage(label)}
              >
                {label}
              </button>
            ))}
          </nav>
        )}
        <button
          type="button"
          aria-label={`Example basket, ${selected.length} items`}
          onClick={() => setPage("Basket")}
          disabled={!interactive}
        >
          <MdShoppingBag />
          <span>{selected.length}</span>
        </button>
      </header>
      {menuOpen && (
        <div className="fixture-drawer">
          <div>
            <strong>Explore</strong>
            <button
              type="button"
              aria-label="Close example menu"
              onClick={() => setMenuOpen(false)}
            >
              <MdClose />
            </button>
          </div>
          {["Home", "Menu", "Basket", "About"].map((label) => (
            <button
              type="button"
              key={label}
              onClick={() => {
                setPage(label);
                setMenuOpen(false);
              }}
            >
              {label}
              <MdArrowForward />
            </button>
          ))}
        </div>
      )}
      {(settings.variant === "bottom-tabs" || example.id === "app-like") && (
        <nav className="fixture-tabs" aria-label="Example navigation">
          {["Home", "Menu", "Basket"].map((label) => (
            <button
              type="button"
              key={label}
              aria-pressed={page === label}
              disabled={!interactive}
              onClick={() => setPage(label)}
            >
              {label}
            </button>
          ))}
        </nav>
      )}
    </>
  );
  return (
    <div
      className={`fixture-content fixture-theme-${settings.theme}${settings.rounded ? " fixture-rounded" : ""}${example.id === "minimal-menu" ? " fixture-minimal" : ""}`}
    >
      {(example.kind === "navigation" || isTemplate) && nav}
      {example.kind === "navigation" ? (
        <div className="fixture-navigation-page">
          <span className="fixture-eyebrow">Your neighborhood favorite</span>
          <h2>
            {page === "Basket" ? "Your basket" : "Good food. Good company."}
          </h2>
          <p>
            {page === "Basket"
              ? `${selected.length} example items selected.`
              : "Pull up a chair. Something delicious is on the menu."}
          </p>
          {page === "Menu" && products.slice(0, 2).map(card)}
        </div>
      ) : example.id === "blank" ? (
        <div className="fixture-blank">
          <MdCodeIcon />
          <h2>A little space for a big idea.</h2>
          <p>Your new component starts here.</p>
        </div>
      ) : (
        <>
          {isTemplate && (
            <div className="fixture-hero">
              <span className="fixture-eyebrow">Fresh from our kitchen</span>
              <h2>
                {example.id === "app-like"
                  ? "What are you craving?"
                  : example.id === "minimal-menu"
                    ? "Simply delicious."
                    : "Good food, closer to home."}
              </h2>
              <p>Made fresh. Shared with love.</p>
              <span className="fixture-open">
                <span />
                Open for orders
              </span>
            </div>
          )}
          {(example.kind === "product-collection" || isTemplate) && (
            <div className="fixture-collection-heading">
              <h2>{isTemplate ? "The favorites" : "Fresh favorites"}</h2>
              <span>{products.length} items</span>
            </div>
          )}
          <div
            className={`fixture-products ${settings.variant === "carousel" ? "fixture-carousel" : ""} ${example.kind === "product-card" ? "fixture-single" : ""} ${example.id === "app-like" || example.id === "minimal-menu" || settings.variant === "list" || settings.variant === "compact" ? "fixture-list" : ""}`}
            style={
              { "--fixture-columns": settings.columns } as React.CSSProperties
            }
          >
            {products.length ? (
              (example.kind === "product-card"
                ? products.slice(0, 1)
                : products
              ).map(card)
            ) : (
              <p className="fixture-no-products">
                Nothing on the menu yet. Check back soon.
              </p>
            )}
          </div>
          {isTemplate && (
            <footer className="fixture-footer">
              {previewStore.name}
              <span>Made for your neighborhood.</span>
            </footer>
          )}
        </>
      )}
      {pendingProduct && (
        <StudioDialog
          title="Choose example options"
          description={pendingProduct.name}
          onClose={() => setPendingProduct(undefined)}
        >
          <p className="studio-muted">
            Try a portion choice using example data.
          </p>
          <fieldset className="studio-fixture-options">
            <legend>Portion</legend>
            {["regular", "large"].map((value) => (
              <label key={value}>
                <input
                  type="radio"
                  name="example-portion"
                  checked={portion === value}
                  onChange={() => setPortion(value)}
                />
                {value === "regular" ? "Regular" : "Large"}
              </label>
            ))}
          </fieldset>
          <div className="studio-dialog-actions">
            <Button
              variant="secondary"
              onClick={() => setPendingProduct(undefined)}
            >
              Cancel
            </Button>
            <Button
              onClick={() => {
                setSelected((ids) => [
                  ...ids,
                  pendingProduct.id + ":" + portion,
                ]);
                setPendingProduct(undefined);
              }}
            >
              Add example item
            </Button>
          </div>
        </StudioDialog>
      )}
      {interactive && selected.length > 0 && (
        <div className="fixture-selection" role="status">
          <MdCheck />
          {selected.length} {selected.length === 1 ? "item" : "items"} in this
          example basket
          <button type="button" onClick={() => setSelected([])}>
            Clear
          </button>
        </div>
      )}
    </div>
  );
}
