const API_BASE = "https://www.themealdb.com/api/json/v1/1";
const STORAGE_KEYS = {
  favorites: "quickRecipeFavorites",
  viewedRecipes: "quickRecipeViewedRecipes"
};

const FALLBACK_IMAGE = "images/default.jpg";
let deferredInstallPrompt = null;

function safeReadJSON(key, fallbackValue) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallbackValue;
  } catch (_) {
    return fallbackValue;
  }
}

function writeJSON(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function getFavorites() {
  return safeReadJSON(STORAGE_KEYS.favorites, []);
}

function setFavorites(value) {
  writeJSON(STORAGE_KEYS.favorites, value);
}

function getViewedRecipesMap() {
  return safeReadJSON(STORAGE_KEYS.viewedRecipes, {});
}

function saveViewedRecipe(recipe) {
  if (!recipe || !recipe.idMeal) return;
  const viewed = getViewedRecipesMap();
  viewed[recipe.idMeal] = recipe;
  writeJSON(STORAGE_KEYS.viewedRecipes, viewed);
}

function getViewedRecipeById(id) {
  const viewed = getViewedRecipesMap();
  return viewed[id] || null;
}

function normalizeMeal(meal) {
  return {
    idMeal: meal.idMeal,
    strMeal: meal.strMeal,
    strMealThumb: meal.strMealThumb || FALLBACK_IMAGE,
    strCategory: meal.strCategory || "Unknown",
    strArea: meal.strArea || "Unknown",
    strInstructions: meal.strInstructions || "",
    ingredients: extractIngredients(meal)
  };
}

function extractIngredients(meal) {
  const items = [];
  for (let i = 1; i <= 20; i += 1) {
    const ingredient = meal[`strIngredient${i}`];
    const measure = meal[`strMeasure${i}`];
    if (ingredient && ingredient.trim()) {
      items.push(`${(measure || "").trim()} ${ingredient.trim()}`.trim());
    }
  }
  return items;
}

function splitSteps(text) {
  return text
    .split(/\r?\n|\.(?=\s+[A-Z])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function isFavorite(recipeId) {
  return getFavorites().some((r) => r.idMeal === recipeId);
}

function toggleFavorite(recipe) {
  const list = getFavorites();
  const exists = list.some((r) => r.idMeal === recipe.idMeal);
  const updated = exists
    ? list.filter((r) => r.idMeal !== recipe.idMeal)
    : [recipe, ...list].slice(0, 40);
  setFavorites(updated);
  return !exists;
}

function registerServiceWorker() {
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("service-worker.js").catch(() => {
        // Registration failure does not block core app behavior.
      });
    });
  }
}

function setInstallMessage(message) {
  const el = document.getElementById("install-message");
  if (el) el.textContent = message;
}

function setupInstallPrompt() {
  const installButton = document.getElementById("install-app-btn");
  if (!installButton) return;
  const inStandaloneMode =
    window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;

  if (inStandaloneMode) {
    installButton.disabled = true;
    setInstallMessage("App already installed.");
  } else {
    setInstallMessage("Install from this button or browser menu.");
  }

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    installButton.disabled = false;
    setInstallMessage("You can install this app for quick access.");
  });

  installButton.addEventListener("click", async () => {
    if (!deferredInstallPrompt) {
      setInstallMessage("Install prompt unavailable. Use your browser menu to install.");
      return;
    }

    deferredInstallPrompt.prompt();
    const result = await deferredInstallPrompt.userChoice;
    if (result.outcome === "accepted") {
      setInstallMessage("App installed successfully.");
    } else {
      setInstallMessage("Install canceled.");
    }
    deferredInstallPrompt = null;
  });

  window.addEventListener("appinstalled", () => {
    setInstallMessage("QuickRecipe Finder is installed.");
    installButton.disabled = true;
    deferredInstallPrompt = null;
  });
}

function setStatus(message) {
  const el = document.getElementById("status-message");
  if (el) {
    el.textContent = message;
  }
}

function createRecipeCard(recipe, { showFavoriteButton = true } = {}) {
  const card = document.createElement("article");
  card.className = "card";
  const favLabel = isFavorite(recipe.idMeal) ? "Remove Favorite" : "Save Favorite";
  card.innerHTML = `
    <img src="${recipe.strMealThumb || FALLBACK_IMAGE}" alt="${recipe.strMeal}" loading="lazy" onerror="this.src='${FALLBACK_IMAGE}'">
    <div class="card-content">
      <strong>${recipe.strMeal}</strong>
      <small>${recipe.strArea} • ${recipe.strCategory}</small>
      <div class="card-actions">
        <a href="recipe.html?id=${encodeURIComponent(recipe.idMeal)}">View Details</a>
        ${
          showFavoriteButton
            ? `<button type="button" data-id="${recipe.idMeal}">${favLabel}</button>`
            : ""
        }
      </div>
    </div>
  `;

  if (showFavoriteButton) {
    const button = card.querySelector("button[data-id]");
    button?.addEventListener("click", () => {
      const becameFavorite = toggleFavorite(recipe);
      button.textContent = becameFavorite ? "Remove Favorite" : "Save Favorite";
      renderFavorites();
    });
  }

  return card;
}

function renderRecipeList(targetId, recipes, options = {}) {
  const container = document.getElementById(targetId);
  if (!container) return;
  container.innerHTML = "";
  if (!recipes.length) {
    container.innerHTML = "<p>No recipes to show.</p>";
    return;
  }
  recipes.forEach((recipe) => {
    container.appendChild(createRecipeCard(recipe, options));
  });
}

function renderFavorites() {
  renderRecipeList("favorites-grid", getFavorites(), { showFavoriteButton: true });
}

async function searchByIngredient(ingredient) {
  const url = `${API_BASE}/filter.php?i=${encodeURIComponent(ingredient)}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error("Recipe request failed.");
  const data = await response.json();
  if (!data.meals) return [];

  return data.meals.map((meal) =>
    normalizeMeal({
      ...meal,
      strCategory: "Recipe",
      strArea: "Various",
      strInstructions: ""
    })
  );
}

async function fetchRecipeById(id) {
  const response = await fetch(`${API_BASE}/lookup.php?i=${encodeURIComponent(id)}`);
  if (!response.ok) throw new Error("Recipe detail request failed.");
  const data = await response.json();
  const meal = data.meals && data.meals[0];
  return meal ? normalizeMeal(meal) : null;
}

async function initializeHomePage() {
  setupInstallPrompt();
  renderFavorites();
  const form = document.getElementById("search-form");
  const input = document.getElementById("ingredient-input");
  if (!form || !input) return;

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const ingredient = input.value.trim();
    if (!ingredient) return;

    setStatus("Searching recipes...");
    try {
      const recipes = await searchByIngredient(ingredient);
      renderRecipeList("results-grid", recipes, { showFavoriteButton: true });
      setStatus(
        recipes.length
          ? `Found ${recipes.length} recipe(s) for "${ingredient}".`
          : `No recipes found for "${ingredient}".`
      );
    } catch (_) {
      // If offline, show whatever has been previously viewed.
      const offlineList = Object.values(getViewedRecipesMap());
      renderRecipeList("results-grid", offlineList, { showFavoriteButton: true });
      setStatus("Offline mode: showing previously viewed recipes.");
    }
  });
}

function renderRecipeDetail(recipe) {
  const container = document.getElementById("recipe-detail");
  if (!container) return;

  if (!recipe) {
    container.innerHTML = "<p>Recipe not found. Try searching again when online.</p>";
    return;
  }

  const steps = splitSteps(recipe.strInstructions);
  const favLabel = isFavorite(recipe.idMeal) ? "Remove Favorite" : "Save Favorite";
  container.innerHTML = `
    <img src="${recipe.strMealThumb || FALLBACK_IMAGE}" alt="${recipe.strMeal}" onerror="this.src='${FALLBACK_IMAGE}'">
    <div class="detail-meta">
      <h2>${recipe.strMeal}</h2>
      <p><strong>Category:</strong> ${recipe.strCategory}</p>
      <p><strong>Cuisine:</strong> ${recipe.strArea}</p>
      <button id="favorite-toggle" type="button">${favLabel}</button>
      <section>
        <h3>Ingredients</h3>
        <ul>
          ${recipe.ingredients.map((item) => `<li>${item}</li>`).join("")}
        </ul>
      </section>
      <section>
        <h3>Steps</h3>
        <ol>
          ${steps.map((step) => `<li>${step}</li>`).join("")}
        </ol>
      </section>
    </div>
  `;

  const favoriteButton = document.getElementById("favorite-toggle");
  favoriteButton?.addEventListener("click", () => {
    const becameFavorite = toggleFavorite(recipe);
    favoriteButton.textContent = becameFavorite ? "Remove Favorite" : "Save Favorite";
  });
}

async function initializeDetailPage() {
  const params = new URLSearchParams(window.location.search);
  const recipeId = params.get("id");
  if (!recipeId) {
    renderRecipeDetail(null);
    return;
  }

  try {
    const recipe = await fetchRecipeById(recipeId);
    if (recipe) saveViewedRecipe(recipe);
    renderRecipeDetail(recipe);
  } catch (_) {
    // If network fails, try local cached data.
    const offlineRecipe = getViewedRecipeById(recipeId);
    renderRecipeDetail(offlineRecipe);
  }
}

function initApp() {
  registerServiceWorker();
  const page = document.body.dataset.page;
  if (page === "home") {
    initializeHomePage();
  } else if (page === "detail") {
    initializeDetailPage();
  }
}

initApp();
