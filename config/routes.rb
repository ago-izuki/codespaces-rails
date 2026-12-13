Rails.application.routes.draw do
  get "map/index"
  get "pages/about"
  get "map" => "map#index"
  resources :ideas do
  resources :comments
  end
  root "pages#homepage"
end
